import { openProxyBridge } from './egress.js'
import { spawn } from 'node:child_process'
import { closeSync, openSync, readFileSync } from 'node:fs'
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
    const launch = container ? {
      binary: '/usr/bin/prlimit',
      // Node 的 V8 会预留较大的虚拟地址空间。仅标准流使用独立地址上限，仍受容器物理内存限制。
      args: [mode === 'stdio' ? '--as=1073741824' : '--as=268435456', '--nofile=1024', '--core=0', '--', binary, ...args],
      env: { LANG: 'C' },
    } : bubblewrapResourceScope(binary, args)
    // 普通进程启动时就独占进程组。bwrap 创建命名空间后、子进程设置父死信号前也能整体终止。
    // PTY 则由 forkpty 建立会话，控制管道关闭后由启动器负责回收。
    const child = spawn(launch.binary, launch.args, {
      cwd: '/', env: launch.env, detached: !dimensions,
      stdio: dimensions ? ['pipe', 'pipe', 'ignore', 'pipe', ...descriptors] : [mode === 'stdio' ? 'pipe' : 'ignore', 'pipe', 'pipe', ...descriptors],
    })
    if (bridge) child.once('close', bridge.close)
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
  } catch (error) {
    bridge?.close()
    throw error
  } finally {
    if (filter !== undefined) closeSync(filter)
  }
}
