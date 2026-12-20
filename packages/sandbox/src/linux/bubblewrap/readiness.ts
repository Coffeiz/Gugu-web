import { lstat, mkdtemp, open, readFile, rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { containerIsolationChecks, runBubblewrapCommand } from './command.js'
import { openBubblewrapStdio } from './stdio.js'
import { createBubblewrapPtyBridge } from './pty.js'

const marker = 'gugu-bubblewrap-rootfs-v2'

export function resolveBubblewrapRootfs(env: NodeJS.ProcessEnv): string | undefined {
  const configured = env.GUGU_BUBBLEWRAP_ROOTFS
  return configured === undefined
    ? (process.platform === 'linux' ? '/var/lib/gugu-sandbox/rootfs' : undefined)
    : configured.trim() || undefined
}

async function trustedRootfs(root: string) {
  if (!root.startsWith('/') || root === '/' || resolve(root) !== root) return false
  for (let entry = root; entry !== '/'; entry = dirname(entry)) {
    const info = await lstat(entry)
    if (!info.isDirectory() || info.uid !== 0 || (info.mode & 0o022) !== 0) return false
  }
  for (const child of ['skills', 'workspace', 'personal', 'project']) {
    const dir = await lstat(join(root, child))
    if (!dir.isDirectory() || dir.uid !== 0 || (dir.mode & 0o022) !== 0) return false
  }
  const [release, hostname, resolver, hosts, machineId] = await Promise.all(
    ['gugu-sandbox-release', 'hostname', 'resolv.conf', 'hosts', 'machine-id']
      .map(file => readFile(join(root, 'etc', file), 'utf8')),
  )
  return release?.trim() === marker && hostname === 'gugu-sandbox\n'
    && resolver === '# Gugu sandbox has no DNS\n' && hosts === '127.0.0.1 localhost\n::1 localhost\n' && machineId === ''
}

async function probeRootfs(rootfs: string) {
  const scratch = await mkdtemp(join(tmpdir(), 'gugu-bwrap-check-'))
  try {
    const directory = await open(scratch, 'r')
    try {
      const mounts = [{ descriptor: directory.fd, target: '/workspace', readonly: false }]
      const result = await runBubblewrapCommand({ rootfs, mounts, cwd: '/workspace',
        command: 'test "$PWD" = /workspace && test -f /etc/gugu-sandbox-release && test ! -e /proc/self/fd/3 && echo ready',
      }, { timeoutMs: 3000, outputBytes: 1024 }).catch(() => null)
      const shell = Boolean(result?.ok && result.stdout.trim() === 'ready')
      const interactive = await probePty().catch(() => false)
      const proxy = shell && await probeProxy().catch(() => false)
      const stdio = shell && await probeStdio().catch(() => false)
      return { shell, interactive, proxy, stdio }

      async function probeStdio() {
        const child = await openBubblewrapStdio({
          rootfs, directory, authorizeRunning: async () => true,
          command: 'test "$PWD" = /workspace/default && test -z "$http_proxy" && read -r token && test "$token" = stdio && python3 -B -c "import json" && node -e "process.exit(parseInt(process.versions.node) === 26 ? 0 : 1)"',
        })
        const timer = setTimeout(child.kill, 3000)
        try {
          child.standardInput.end('stdio\n')
          child.standardOutput.resume()
          child.standardError.resume()
          return (await child.wait()).exitCode === 0
        } finally {
          clearTimeout(timer)
          child.dispose()
        }
      }

      // 仅用临时回环服务验证隔离通道，不向管理员代理或公网发送探测请求。
      async function probeProxy() {
        const token = randomUUID()
        const server = createServer(socket => {
          socket.on('error', () => socket.destroy())
          socket.end(token + '\n')
        })
        server.listen(0, '127.0.0.1')
        await once(server, 'listening')
        try {
          const address = server.address()
          if (!address || typeof address === 'string') return false
          const probe = await runBubblewrapCommand({ rootfs, mounts, cwd: '/workspace',
            egressProxyUrl: `http://127.0.0.1:${address.port}`,
            command: `bash -c 'if true 2>/dev/null >/dev/tcp/127.0.0.1/${address.port}; then exit 1; fi; cat </dev/tcp/127.0.0.1/18080'`,
          }, { timeoutMs: 3000, outputBytes: 1024 })
          return probe.ok && probe.stdout.trim() === token
        } finally { server.close() }
      }

      async function probePty() {
        const pty = await createBubblewrapPtyBridge(rootfs).open({
          terminalId: randomUUID(), sandboxCwd: '/workspace', sandboxMounts: mounts,
          cols: 80, rows: 24, networkProfile: 'none', timeoutMs: 3000,
        })
        try {
          // 两段在命令回显中分离，只有实际执行后的输出才含完整标记。
          const token = randomUUID()
          await pty.write(Buffer.from(`printf '%s%s\\n' '${token.slice(0, 18)}' '${token.slice(18)}'\n`))
          let output = ''
          for await (const chunk of pty.output()) {
            output = (output + Buffer.from(chunk).toString('utf8')).slice(-4096)
            if (output.includes(token)) return true
          }
          return false
        } finally { await pty.close() }
      }
    } finally { await directory.close() }
  } finally { await rm(scratch, { recursive: true, force: true }) }
}

export async function isolatedShellReadiness(rootfs?: string) {
  const container = process.env.GUGU_BUBBLEWRAP_SCOPE === 'container'
  const linuxUser = process.platform === 'linux' && process.getuid?.() !== 0
  const trusted = Boolean(rootfs && linuxUser && await trustedRootfs(rootfs).catch(() => false))
  const limits = container ? containerIsolationChecks() : {}
  // 用固定的只读根和 true 区分命名空间、挂载策略与资源限额，不能用它授权用户命令。
  const namespace = container && trusted && rootfs
    ? await promisify(execFile)('/usr/bin/bwrap', ['--unshare-user', '--unshare-net', '--unshare-pid',
        '--die-with-parent', '--ro-bind', rootfs, '/', '--', '/bin/true'],
      { timeout: 3000, maxBuffer: 1024, env: { LANG: 'C' } }).then(() => true, () => false)
    : undefined
  const ready = trusted && namespace !== false && Object.values(limits).every(Boolean)
  const probes = ready && rootfs ? await probeRootfs(rootfs).catch(() => null) : null
  const supported = probes?.shell === true
  const ptySupported = probes?.interactive === true
  const stdioSupported = probes?.stdio === true
  const checks = { linuxUser, rootfs: trusted, ...limits, ...(namespace === undefined ? {} : { namespace }),
    ...(ready ? { shell: supported, pty: ptySupported, stdio: stdioSupported } : {}) }
  const reason = linuxUser && rootfs && !trusted ? '沙盒运行根不完整或不可信，请安装新版 Bubblewrap 运行根'
    : container
    ? '容器沙盒未就绪，请检查未通过的隔离项、容器资源限额和安全策略'
    : '独立文件系统沙盒未就绪，请检查运行环境、Bubblewrap、AppArmor 和 systemd 用户服务'
  return { executionBackend: 'bubblewrap' as const, supported, ptySupported, stdioSupported, checks, checkAvailable: Boolean(rootfs),
    proxyEnforcement: probes?.proxy === true,
    ...(!probes?.proxy ? { proxyEnforcementReason: '沙盒代理通道不可用，请检查独立运行根的 perl-base 和套接字权限' } : {}),
    ...(supported ? {} : { reason }),
  }
}

/** 合并并发检查，运行配置变化仍由调用方实时复核。 */
export function createIsolatedShellReadiness(rootfs?: string) {
  let pending: ReturnType<typeof isolatedShellReadiness> | undefined
  let checkedAt = 0
  return () => {
    if (!pending || (checkedAt !== 0 && Date.now() - checkedAt >= 30_000)) {
      checkedAt = 0
      pending = isolatedShellReadiness(rootfs).finally(() => { checkedAt = Date.now() })
    }
    return pending
  }
}
