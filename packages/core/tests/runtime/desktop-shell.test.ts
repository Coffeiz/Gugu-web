import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { formatToolResult } from '../../src/agent/providers/tool-result-format.js'
import { createHostShellGrants, shellConfirmationMode } from '../../src/agent/security/shell-policy.js'
import { tmpdir } from 'node:os'
import { expect, it, vi } from 'vitest'
import type { Kysely } from 'kysely'
import type { Database } from '../../src/data/schema.js'
import type { createSqliteToolConfirmation } from '../../src/agent/interactions/sqlite-confirmation.js'
import type { ToolScope } from '../../src/agent/tools/contracts.js'
import { createDesktopShellTool, isAmbiguousWindowsShellWorkdir } from '../../src/runtime/desktop-shell.js'

vi.mock('@gugu/sandbox/desktop', async importOriginal => ({
  ...await importOriginal<typeof import('@gugu/sandbox/desktop')>(),
  desktopShellPlatform: () => platform,
}))

const platform = {
  id: 'synthetic-desktop',
  method: 'seatbelt',
  diagnostics: vi.fn(),
  createExecutor: vi.fn(),
  command: vi.fn(),
}

it('Windows 只接受明确的盘符路径、UNC 共享路径或工作区相对目录', () => {
  for (const path of [String.raw`D:\下载`, 'D:/下载', String.raw`\\server\share\下载`, '.', String.raw`资料\子目录`])
    expect(isAmbiguousWindowsShellWorkdir(path)).toBe(false)
  for (const path of ['D:', 'D:下载', String.raw`\下载`, '/下载', String.raw`\\server`, String.raw`\\.\PIPE\service`])
    expect(isAmbiguousWindowsShellWorkdir(path)).toBe(true)
})

it('本机模式无需 workdir 也能读取绝对路径，首次确认后沿用会话授权', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'gugu-shell-workspace-'))
  const workspace = join(directory, 'workspace')
  const external = join(directory, '下载.txt')
  await mkdir(workspace)
  await writeFile(external, '合成证据')
  const db = { transaction: () => ({ execute: (callback: (tx: unknown) => unknown) => callback({}) }) } as unknown as Kysely<Database>
  const prepare = vi.fn(async () => ({ ok: true, value: { id: 'synthetic-intent' } }))
  const verify = vi.fn(async () => ({ ok: true, value: {} }))
  const confirmation = { gate: { prepare, verify }, claim: async () => true } as unknown as ReturnType<typeof createSqliteToolConfirmation>
  let automaticMode = false
  const access = async () => ({ automaticMode, shellEnabled: true, dangerousEnabled: true })
  platform.createExecutor.mockClear()
  platform.diagnostics.mockResolvedValue({ supported: false, methods: [] })
  let revision = 'first'
  let workspaceAvailable = true
  const tool = await createDesktopShellTool(db, confirmation, JSON.stringify, access,
    async () => workspaceAvailable ? { path: workspace, identity: 'synthetic-workspace' } : null, undefined, undefined,
    async () => ({ mode: 'local', revision }))
  const scope: ToolScope = {
    identity: { ownerId: 'owner', sessionId: 'local-workspace', runId: 'run' },
    roundId: 'round', signal: new AbortController().signal, resolution: null,
    async execute() { throw new Error('不应嵌套执行工具') },
  }
  const command = process.platform === 'win32' ? `Get-Content -Encoding UTF8 -LiteralPath '${external}'` : `cat -- '${external}'`
  // 每次调用使用独立的执行期限，避免多次启动 PowerShell 共用一个倒计时。
  const run = (input: Record<string, unknown>, current = scope) => tool!.execute(input, { ...current, signal: AbortSignal.timeout(30_000) }, { id: 'call', name: 'shell', input })
  try {
    expect(tool!.validate({ command, cwd: workspace }).success).toBe(false)
    expect(tool!.validate({ command, scope: 'system' }).success).toBe(false)
    expect(tool!.validate({ command: 'x'.repeat(16_385) }).success).toBe(false)
    expect(await run({ command: 'pwd\u202epwd' })).toMatchObject({ executed: false })
    expect(prepare).not.toHaveBeenCalled()

    expect(await run({ command })).toMatchObject({ kind: 'waiting' })
    expect(prepare).toHaveBeenCalledOnce()
    expect(await run({ command }, { ...scope, resolution: {} as NonNullable<ToolScope['resolution']> })).toMatchObject({
      successful: true, value: { scope: 'system', cwd: workspace, stdout: expect.stringContaining('合成证据') },
    })
    expect(verify).toHaveBeenCalledOnce()
    workspaceAvailable = false
    expect(await run({ command, workdir: directory }, { ...scope, identity: { ...scope.identity, runId: 'next' } })).toMatchObject({
      successful: true, value: { scope: 'system', cwd: directory },
    })
    expect(prepare).toHaveBeenCalledOnce()
    expect(platform.createExecutor).not.toHaveBeenCalled()
    workspaceAvailable = true
    revision = 'mode-changed'
    expect(await run({ command })).toMatchObject({ kind: 'waiting' })
    expect(prepare).toHaveBeenCalledTimes(2)
    automaticMode = true
    expect(await run({ command }, { ...scope, identity: { ...scope.identity, sessionId: 'automatic-local' } })).toMatchObject({
      successful: true, value: { scope: 'system', cwd: workspace },
    })
    expect(prepare).toHaveBeenCalledTimes(2)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}, 90_000)

it('隔离模式的 workdir 可省略或指向工作区子目录，外部目录不触发宿主授权', async () => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'gugu-shell-workspace-'))
  const child = join(directory, 'child')
  await mkdir(child)
  const prepare = vi.fn()
  const confirmation = { gate: { prepare } } as unknown as ReturnType<typeof createSqliteToolConfirmation>
  platform.diagnostics.mockResolvedValue({ supported: true, methods: [platform.method] })
  platform.createExecutor.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
  try {
    const tool = await createDesktopShellTool({} as Kysely<Database>, confirmation, JSON.stringify,
      async () => ({ automaticMode: false, shellEnabled: true, dangerousEnabled: true }),
      async () => ({ path: directory, identity: 'synthetic-workspace' }))
    const scope: ToolScope = {
      identity: { ownerId: 'owner', sessionId: 'workspace', runId: 'run' },
      roundId: 'round', signal: AbortSignal.timeout(5000), resolution: null,
      async execute() { throw new Error('不执行测试命令') },
    }
    for (const workdir of [undefined, 'child', child]) {
      const input = { command: 'pwd', ...(workdir ? { workdir } : {}) }
      expect(await tool!.execute(input, scope, { id: 'call', name: 'shell', input }))
        .toMatchObject({ value: { error: '桌面原生隔离不可用' } })
    }
    const input = { command: 'pwd', workdir: tmpdir() }
    expect(await tool!.execute(input, scope, { id: 'call', name: 'shell', input }))
      .toMatchObject({ executed: false, value: { error: expect.stringContaining('工作区内') } })
    expect(prepare).not.toHaveBeenCalled()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('读取工作区失败时回报未执行，而非执行结果未知', async () => {
  const tool = await createDesktopShellTool({} as Kysely<Database>, {} as ReturnType<typeof createSqliteToolConfirmation>,
    JSON.stringify, async () => ({ automaticMode: false, shellEnabled: true, dangerousEnabled: true }),
    async () => { throw new Error('合成工作区错误') }, undefined, undefined, async () => ({ mode: 'local', revision: '' }))
  const call = { id: 'call', name: 'shell', input: { command: 'pwd' } }
  const scope: ToolScope = {
    identity: { ownerId: 'owner', sessionId: 'unavailable-workspace', runId: 'run' },
    roundId: 'round', signal: AbortSignal.timeout(5000), resolution: null,
    async execute() { throw new Error('不执行测试命令') },
  }
  expect(await tool!.execute(call.input, scope, call)).toMatchObject({
    executed: false, value: { error: '会话绑定的工作区已失效' },
  })
})

it('宿主机授权在同一会话跨 Run 使用，读取不续期且不跨用户和会话', () => {
  let now = 0
  const grants = createHostShellGrants(30 * 60 * 1000, () => now)
  const identity = { ownerId: 'owner', sessionId: '1', runId: 'run' }
  grants.approve(identity, 'access')
  now = 29 * 60 * 1000
  expect(grants.permits({ ...identity, runId: 'next' }, 'access')).toBe(true)
  expect(grants.permits({ ...identity, ownerId: 'other' }, 'access')).toBe(false)
  expect(grants.permits({ ...identity, sessionId: '2' }, 'access')).toBe(false)
  now = 30 * 60 * 1000
  expect(grants.permits(identity, 'access')).toBe(false)
  grants.approve(identity, 'access')
  expect(grants.permits(identity, 'changed')).toBe(false)
  expect(grants.permits(identity, 'access')).toBe(false)
})

it('Shell 普通和自动模式共用风险规则，已发放的确认仍须复核', () => {
  const normal = { system: false, isolatedWorkspace: false, approvalPolicy: 'ask' as const, hasResolution: false }
  const dangerous = { risk: 'dangerous', needsConfirmation: true } as const
  const write = { risk: 'write', needsConfirmation: false } as const
  const safe = { risk: 'safe', needsConfirmation: false } as const
  expect(shellConfirmationMode(safe, normal)).toBe('execute')
  expect(shellConfirmationMode(write, { ...normal, isolatedWorkspace: true })).toBe('execute')
  expect(shellConfirmationMode(write, normal)).toBe('request')
  expect(shellConfirmationMode(dangerous, normal)).toBe('request')
  expect(shellConfirmationMode(dangerous, { ...normal, approvalPolicy: 'never' })).toBe('execute')
  expect(shellConfirmationMode(dangerous, { ...normal, hasResolution: true, approvalPolicy: 'never' })).toBe('verify')
  expect(shellConfirmationMode(safe, { ...normal, hasResolution: true })).toBe('stale')
})

it('共享父工作区按相同自动模式和操作风险决定挂载权限', async () => {
  const db = {} as Kysely<Database>
  const prepare = vi.fn(async () => ({ ok: true, value: { id: '合成确认' } }))
  const confirmation = { gate: { prepare } } as unknown as ReturnType<typeof createSqliteToolConfirmation>
  const execute = vi.fn(async () => ({ exitCode: 0, timedOut: false, stdout: '合成结果', stderr: '' }))
  platform.diagnostics.mockResolvedValue({ supported: true, methods: ['seatbelt'], checkAvailable: true })
  platform.createExecutor.mockResolvedValue({ id: 'seatbelt', capabilities: {
    filesystem: true, networkDeny: true, uiDeny: true, timeout: true, cancellation: true,
  }, execute })
  platform.command.mockImplementation((text: string) => text)
  let automaticMode = false
  let shellEnabled = true
  const workspace = await realpath(tmpdir())
  const tool = await createDesktopShellTool(db, confirmation, JSON.stringify,
    async () => ({ automaticMode, shellEnabled, dangerousEnabled: true }), async () => ({ path: workspace, identity: '合成目录身份' }))
  const scope: ToolScope = {
    identity: { ownerId: 'owner', sessionId: '2', runId: 'child' },
    roundId: 'round', signal: AbortSignal.timeout(5000), resolution: null,
    async execute() { throw new Error('不应执行宿主命令') },
  }
  const input = { command: 'echo sample > sample.txt' }
  const call = { id: 'call', name: 'shell', input }
  expect(await tool!.execute(input, scope, call)).toMatchObject({ kind: 'waiting' })
  expect(execute).not.toHaveBeenCalled()
  expect(prepare.mock.calls).toHaveLength(1)
  automaticMode = true
  expect(await tool!.execute(input, scope, call)).toMatchObject({
    successful: true, mutated: true, value: { workspace_persistence: '工作区内的写入可持久保存' },
  })
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({ cwd: workspace, readonlyPaths: [], readwritePaths: [workspace] }),
    expect.any(AbortSignal), undefined)
  expect(await tool!.execute({ ...input, workdir: '..' }, scope, call)).toMatchObject({ executed: false })
  shellEnabled = false
  expect(await tool!.execute(input, scope, call)).toMatchObject({ executed: false })
  expect(execute).toHaveBeenCalledOnce()
  shellEnabled = true
  const read = { command: 'pwd' }
  expect(await tool!.execute(read, scope, { ...call, input: read })).toMatchObject({ successful: true, mutated: false })
  expect(execute).toHaveBeenLastCalledWith(expect.objectContaining({ cwd: workspace, readonlyPaths: [workspace], readwritePaths: [] }),
    expect.any(AbortSignal), undefined)
})

it.each([false, true])('自动模式为 %s 时按审批策略执行并逐项回报废纸篓结果', async automaticMode => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-trash-result-'))
  try {
    await Promise.all(['local.txt', 'external.txt'].map(name => writeFile(join(directory, name), '合成内容')))
    const db = { transaction: () => ({ execute: (callback: (tx: unknown) => unknown) => callback({}) }) } as unknown as Kysely<Database>
    const confirmation = {
      gate: { verify: vi.fn(async () => ({ ok: true, value: {} })) },
      claim: async () => true,
    } as unknown as ReturnType<typeof createSqliteToolConfirmation>
    const move = vi.fn(async (target: { path: string }) => {
      if (basename(target.path) === 'external.txt') throw new Error('合成系统拒绝')
    })
    platform.diagnostics.mockResolvedValue({ supported: true, methods: ['seatbelt'], checkAvailable: true })
    const tool = await createDesktopShellTool(db, confirmation, JSON.stringify,
      async () => ({ automaticMode, shellEnabled: true, dangerousEnabled: false }), async () => ({ path: directory, identity: 'trash-workspace' }), undefined, move)
    const input = { workdir: directory, command: 'rm -f local.txt external.txt' }
    const scope: ToolScope = {
      identity: { ownerId: 'owner', sessionId: '1', runId: 'run' },
      roundId: 'round', signal: AbortSignal.timeout(5000), resolution: automaticMode ? null : {} as NonNullable<ToolScope['resolution']>,
      async execute() { throw new Error('移入废纸篓不应调用普通 Shell 执行器') },
    }
    const result = await tool!.execute(input, scope, { id: 'call', name: 'shell', input })
    expect(confirmation.gate.verify).toHaveBeenCalledTimes(automaticMode ? 0 : 1)
    expect(move).toHaveBeenCalledTimes(2)
    expect(result).toMatchObject({ kind: 'completed', successful: false, executed: true, mutated: true,
      value: { status: 'partial', movedToTrash: [expect.stringMatching(/local\.txt$/u)], failed: [expect.stringMatching(/external\.txt$/u)] } })
    if (result.kind !== 'completed') throw new Error('废纸篓操作尚未完成')
    const projected = formatToolResult('shell', JSON.stringify(result.value), true)
    expect(projected).toContain('（shell） · 部分成功')
    expect(projected).toContain('[已移入废纸篓]')
    expect(projected).toContain('[未移入废纸篓]')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('隔离模式未绑定工作区时，省略 workdir 的删除不能移入废纸篓', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-trash-absolute-'))
  try {
    const root = await realpath(directory)
    const path = join(root, '探测文件.txt')
    const destination = join(root, '模拟废纸篓.txt')
    await writeFile(path, '合成内容')
    const move = vi.fn(async (target: { path: string }) => rename(target.path, destination))
    platform.diagnostics.mockResolvedValue({ supported: true, methods: ['seatbelt'] })
    const tool = await createDesktopShellTool({} as Kysely<Database>, {} as ReturnType<typeof createSqliteToolConfirmation>,
      JSON.stringify, async () => ({ automaticMode: true, shellEnabled: true, dangerousEnabled: false }),
      undefined, undefined, move)
    const scope: ToolScope = {
      identity: { ownerId: 'owner', sessionId: '1', runId: 'run' },
      roundId: 'round', signal: AbortSignal.timeout(5000), resolution: null,
      async execute() { throw new Error('移入废纸篓不应调用普通 Shell 执行器') },
    }
    const run = (command: string) => {
      const input = { command }
      return tool!.execute(input, scope, { id: 'call', name: 'shell', input })
    }
    expect(await run('rm ./探测文件.txt')).toMatchObject({ executed: false,
      value: { error: expect.stringContaining('临时目录') } })
    expect(move).not.toHaveBeenCalled()
    expect(await run(`rm -- '${path}'`)).toMatchObject({ executed: false })
    expect(move).not.toHaveBeenCalled()
    await expect(readFile(path, 'utf8')).resolves.toBe('合成内容')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
