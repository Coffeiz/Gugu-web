import { openProxyBridge } from './egress.js'
import { spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync } from 'node:fs'
import { bubblewrapArguments, inheritBubblewrapMounts, type BubblewrapLaunch } from './bubblewrap.js'

/** systemd 在启动子进程前将其加入带资源上限的 cgroup v2 scope。 */
function bubblewrapResourceScope(binary: string, args: readonly string[]) {
  const env: NodeJS.ProcessEnv = { LANG: 'C' }
  const uid = process.getuid?.()
  if (uid === undefined || uid === 0) throw new Error('资源隔离需要非 root Linux 执行环境')
  const runtime = `/run/user/${uid}`
  env.XDG_RUNTIME_DIR = runtime
  env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${runtime}/bus`
  return {
    binary: '/usr/bin/systemd-run',
    args: ['--user', '--scope', '--quiet', '-p', 'TasksMax=64', '-p', 'MemoryMax=268435456',
      '-p', 'MemorySwapMax=0', '-p', 'CPUQuota=100%', '--', binary, ...args],
    env,
  }
}

// 普通容器没有用户 systemd。先验证部署方实际施加的 cgroup v2 上限，再限制单进程资源。
export function containerIsolationChecks(read = (path: string) => readFileSync(path, 'utf8').trim()) {
  const value = (path: string) => {
    try { return read(path) } catch { return '' }
  }
  const limit = (name: string) => value('/sys/fs/cgroup/' + name)
  const [quota = 0, period = 0] = limit('cpu.max').split(/\s+/).map(Number)
  const status = value('/proc/self/status')
  const bounded = (n: number) => Number.isSafeInteger(n) && n > 0
  return {
    cpu: bounded(quota) && bounded(period),
    memory: bounded(Number(limit('memory.max'))),
    swap: limit('memory.swap.max') === '0',
    pids: bounded(Number(limit('pids.max'))),
    cgroup: value('/proc/self/cgroup') === '0::/',
    noNewPrivileges: /^NoNewPrivs:\s+1$/m.test(status),
    capabilities: /^CapBnd:\s+0+$/m.test(status),
    seccomp: /^Seccomp:\s+2$/m.test(status),
  }
}

/** 命令、PTY 和标准流共享句柄布局和隔离策略。过滤器打开失败或资源限制缺失时不启动子进程。 */
export async function spawnBubblewrap(request: BubblewrapLaunch, mode: 'command' | 'stdio' | [string, string]) {
  if (process.platform !== 'linux' || process.getuid?.() === 0) throw new Error('Bubblewrap 需要非 root Linux 执行环境')
  const dimensions = Array.isArray(mode) ? mode : undefined
  const container = process.env.GUGU_BUBBLEWRAP_SCOPE === 'container'
  const first = dimensions ? 4 : 3
  const { mounts, descriptors } = inheritBubblewrapMounts(request.mounts, first)
  const binary = dimensions ? '/usr/libexec/gugu-bubblewrap-pty' : '/usr/bin/bwrap'
  if (container && !Object.values(containerIsolationChecks()).every(Boolean))
    throw new Error('沙盒容器资源限制未就绪')
  const bridge = request.egressProxyUrl ? await openProxyBridge(request.egressProxyUrl) : undefined
  let filter: number | undefined
  try {
    filter = container ? openSync('/usr/libexec/gugu-command.bpf', 'r') : undefined
    const args = bubblewrapArguments({ ...request, mounts }, container ? first + descriptors.length : undefined, bridge?.path)
    if (filter !== undefined) descriptors.push(filter)
    if (dimensions) args.unshift(...dimensions)
    return launchBubblewrap(container, mode, binary, args, descriptors, bridge?.close)
  } catch (error) {
    bridge?.close()
    throw error
  } finally {
    if (filter !== undefined) closeSync(filter)
  }
}

/** 仅限已经过 system 授权的一体化容器。普通命令、PTY 和 MCP 无法通过请求参数选择此入口。 */
export function spawnContainerSystemShell(command: string, cwd: string) {
  if (process.platform !== 'linux' || process.getuid?.() === 0 || process.env.GUGU_BUBBLEWRAP_SCOPE !== 'container'
    || !existsSync('/.dockerenv') || !Object.values(containerIsolationChecks()).every(Boolean))
    throw new Error('容器系统执行环境未就绪')
  // 只复用当前容器文件系统及网络，屏蔽外层进程、设备与内核视图。保留 PID 隔离以回收后台后代。
  const filter = openSync('/usr/libexec/gugu-command.bpf', 'r')
  try {
    return launchBubblewrap(true, 'command', '/usr/bin/bwrap', [
      '--unshare-user', '--unshare-pid', '--die-with-parent', '--cap-drop', 'ALL', '--seccomp', '3',
      '--bind', '/', '/', '--dev', '/dev', '--size', '1048576', '--tmpfs', '/proc', '--size', '1048576', '--tmpfs', '/sys',
      '--chdir', cwd, '--clearenv', '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'PATH', '/usr/local/bin:/usr/bin:/bin',
      '--setenv', 'MALLOC_ARENA_MAX', '1', '--setenv', 'NODE_OPTIONS', '--jitless --max-old-space-size=96',
      '--', '/bin/bash', '--noprofile', '--norc', '-c', command,
    ], [filter])
  } finally { closeSync(filter) }
}

function launchBubblewrap(container: boolean, mode: 'command' | 'stdio' | [string, string],
  binary: string, args: string[], descriptors: number[], onClose?: () => void) {
  const dimensions = Array.isArray(mode)
  const launch = container ? {
    binary: '/usr/bin/prlimit',
    // V8 和 FFmpeg 的文件映射需要更多虚拟地址。限制数据段，物理内存仍受容器 cgroup 约束。
    args: ['--as=1073741824', '--data=268435456', '--nofile=1024', '--core=0', '--', binary, ...args],
    env: { LANG: 'C' },
  } : bubblewrapResourceScope(binary, args)
  // 普通进程启动时就独占进程组。bwrap 创建命名空间后、子进程设置父死信号前也能整体终止。
  // PTY 则由 forkpty 建立会话，控制管道关闭后由启动器负责回收。
  const child = spawn(launch.binary, launch.args, {
    cwd: '/', env: launch.env, detached: !dimensions,
    stdio: dimensions ? ['pipe', 'pipe', 'ignore', 'pipe', ...descriptors] : [mode === 'stdio' ? 'pipe' : 'ignore', 'pipe', 'pipe', ...descriptors],
  })
  if (onClose) child.once('close', onClose)
  const terminate = () => {
    if (child.exitCode !== null || child.signalCode !== null || !child.pid || child.pid <= 1) return
    if (dimensions) {
      child.stdio[3]?.destroy()
      return
    }
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
    }
  }
  return { child, terminate }
}
