import assert from 'node:assert/strict'
import test from 'node:test'
import { isolatedShellReadiness, resolveBubblewrapRootfs } from '@gugu/sandbox/linux/readiness'
import { createTerminalShellExecution } from '../../src/modules/terminals/shell/command.js'
import { createTerminalPtyRuntime } from '../../src/modules/terminals/pty/runtime.js'

test('Linux 默认探测标准运行根，自定义路径和显式关闭优先', () => {
  assert.equal(resolveBubblewrapRootfs({}), process.platform === 'linux' ? '/var/lib/gugu-sandbox/rootfs' : undefined)
  assert.equal(resolveBubblewrapRootfs({ GUGU_BUBBLEWRAP_ROOTFS: '/opt/gugu/rootfs' }), '/opt/gugu/rootfs')
  assert.equal(resolveBubblewrapRootfs({ GUGU_BUBBLEWRAP_ROOTFS: '' }), undefined)
})

test('独立根文件系统未实现时禁止将默认 Bubblewrap 作为可用终端沙盒', async () => {
  const readiness = await isolatedShellReadiness()
  assert.equal(readiness.supported, false)
  assert.match(readiness.reason!, /独立文件系统/)
})

test('独立根未就绪时命令和交互终端都不能启动进程', async () => {
  const readiness = await isolatedShellReadiness()
  const facts = { adminEnabled: true, userEnabled: true, sandboxEnabled: true,
    sandboxReady: readiness.supported, sandboxReason: readiness.reason, sessionOwned: true,
    workspaceValid: true, filesystemAuthorizationAvailable: true, fullUserSandboxWrite: false,
    adminDangerousEnabled: true, userDangerousEnabled: true }
  let launches = 0
  const snapshot = { facts, sessionId: 1, workspaceId: null, networkProfile: 'none' as const }
  const execute = createTerminalShellExecution({
    read: async () => snapshot, redeem: async () => false, confirm: async () => ({ allowed: false }),
    run: async () => { launches++; throw new Error('不应启动') },
  })
  const result = await execute('owner', 'terminal', 'request', {
    command: 'pwd', cwd: '.', timeout: 30, maxOutputChars: 100, network: 'none',
  }, new AbortController().signal)
  assert.equal(result.ok, false)
  assert.match(result.stderr, /独立文件系统/)
  const pty = createTerminalPtyRuntime({
    authorize: async () => {}, read: async () => ({ mode: 'interactive-pty', shellMode: 'sandbox' } as never),
    snapshot: async () => snapshot, mounts: async () => { launches++; throw new Error('不应挂载') },
    manager: { startWithSubscription: async () => { launches++; throw new Error('不应启动') } },
  })
  await assert.rejects(pty.startWithSubscription('owner', 'terminal'), /没有可用的 Shell/)
  assert.equal(launches, 0)
})

test('Shell 和 PTY 分别探测，关闭沙盒时两者均不可用', async () => {
  const { createTerminalAccessReader, createTerminalRuntimeSettingsReader } = await import('../../src/modules/terminals/settings.js')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const root = await mkdtemp(tmpdir() + '/terminal-probe-')
  try {
    for (const supported of [true, false]) for (const ptySupported of [true, false]) {
      const read = createTerminalRuntimeSettingsReader(root + '/config.json', {}, async () => ({ supported, ptySupported }), 'none')
      const settings = await read()
      const access = await createTerminalAccessReader(read)()
      assert.equal(settings.sandboxReady, supported)
      assert.equal(settings.ptyReady, ptySupported)
      assert.equal(access.sandboxReady, supported || ptySupported)
      assert.equal(access.terminalMode === 'auto', ptySupported)
    }
    const read = createTerminalRuntimeSettingsReader(root + '/config.json', { SANDBOX__ENABLED: 'false' },
      async () => ({ supported: true, ptySupported: true }), 'none')
    assert.equal((await createTerminalAccessReader(read)()).sandboxReady, false)
  } finally { await rm(root, { recursive: true }) }
})

test('用户可写目录不能充当可信运行根，所有隔离入口保持关闭', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const root = await mkdtemp(tmpdir() + '/untrusted-root-')
  try {
    const readiness = await isolatedShellReadiness(root)
    assert.equal(readiness.checks.rootfs, false)
    assert.equal(readiness.supported || readiness.ptySupported || readiness.stdioSupported || readiness.proxyEnforcement, false)
  } finally { await rm(root, { recursive: true }) }
})

test('网页命令省略联网字段时实时跟随管理员设置，保留显式断网', async () => {
  const { default: Fastify } = await import('fastify')
  const { registerTerminalCommandRoutes } = await import('../../src/modules/terminals/shell/command.js')
  const app = Fastify()
  let profile: 'none' | 'egress' = 'none'
  const observed: string[] = []
  registerTerminalCommandRoutes(app, {
    async requireUser() {},
    ownerIdFromRequest: () => 'owner-a',
    async defaultNetwork() { return profile },
    async start(_owner, _terminal, input) {
      observed.push(input.network)
      throw Object.assign(new Error('测试只检查转发参数'), { statusCode: 409 })
    },
    async cancel() { return { cancelled: false } },
  })
  try {
    const send = (network?: string) => app.inject({ method: 'POST', url: '/api/v1/terminals/demo/input',
      payload: { command: 'pwd', network } })
    await send()
    profile = 'egress'
    await send()
    await send('none')
    assert.equal((await send('direct')).statusCode, 422)
    assert.deepEqual(observed, ['none', 'egress', 'none'])
  } finally { await app.close() }
})
