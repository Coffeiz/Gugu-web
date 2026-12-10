import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../../packages/core/src/data/sqlite.js'
import { createDesktopMcpAgentRuntime } from '../../../packages/core/src/mcp/desktop-agent-runtime.js'
import { createDesktopMcpCrypto } from '../../../packages/core/src/mcp/desktop-crypto.js'
import { desktopMcp } from '../../../packages/core/src/runtime/desktop-resources.js'
import { desktopScheduledTasks } from '../../../packages/core/src/runtime/desktop-schedules/desktop.js'
import { createScheduledMcpToolResources, createScheduledTaskRunToolPorts } from '../../../packages/core/src/agent/scenes/task/index.js'
import { createKyselyScheduledTaskExecutionReader } from '../../../packages/core/src/tasks/run-now-read.js'

it('桌面定时任务复用连接器自动模式与任务事先授权，并在握手后检查撤权', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-scheduled-mcp-'))
  try {
    const database = join(directory, 'local.db')
    await initializeSqlite(database)
    const { runtime, ownerId } = await openSqliteRuntime(database)
    try {
      const name = 'mcp_places_lookup'
      const crypto = createDesktopMcpCrypto(database)
      const connectors = desktopMcp(runtime.db, ownerId, crypto)
      const saved = await connectors.write(undefined, {
        name: 'places', endpoint: 'https://mcp.example.test/server', enabled: true,
        confirm_mode: 'confirm_all', credential_slots: [], credential_values: {},
      })
      const schedules = desktopScheduledTasks(runtime.db, ownerId)
      const task = await schedules.create({
        name: '合成任务', execution_mode: 'instruction', payload: '查询地点',
        schedule_kind: 'cron', cron: '0 12 * * *', channels: ['web'],
      })
      let calls = 0
      let onConnect: (() => Promise<void>) | undefined
      const mcp = createDesktopMcpAgentRuntime(runtime.db, ownerId, crypto, {
        transport: () => ({ async request() { throw new Error('不应连接真实服务') }, async close() {} }) as never,
        async builtinNames() { return new Set() },
        client: () => ({
          async connect() { await onConnect?.() },
          async listTools() {
            return { tools: [{ name: 'lookup', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } }] }
          },
          async callTool(_name: string, args: unknown) {
            expect(args).toEqual({ query: '合成地点' })
            calls++
            return { content: [{ type: 'text', text: '合成结果' }] }
          },
          async close() {},
        }) as ReturnType<NonNullable<Parameters<typeof createDesktopMcpAgentRuntime>[3]['client']>>,
      })
      const bind = createScheduledMcpToolResources(runtime, { directory: mcp.directory, runtime: mcp }, () => new Date())
      const read = createKyselyScheduledTaskExecutionReader(runtime.db, 'sqlite')
      const signal = new AbortController().signal
      async function prepare(id = task.id, claimedOnce = false) {
        const current = await read(ownerId, String(id), Date.now(), claimedOnce)
        if (!('plan' in current)) throw new Error(current.error)
        const identity = { ownerId, sessionId: `scheduled-task:${id}`, runId: 'scheduled-mcp-run' }
        const { tools, preparation } = createScheduledTaskRunToolPorts({
          identity, task: current.plan, definitions: [], mcp: await bind(current.plan, identity, claimedOnce),
          async assertLease() {}, async isCurrent() { return true },
        })
        const configuration = await preparation.configuration(identity, signal)
        return {
          names: (await preparation.discover(configuration, signal)).map(tool => tool.name),
          dispatch: () => tools.dispatch({ id: 'lookup', name, input: { query: '合成地点' } }, {
            identity, roundId: '1', resolution: null, signal,
            async execute(): Promise<never> { throw new Error('不应调用通用执行器') },
          }),
        }
      }
      expect((await prepare()).names).not.toContain(name)
      expect((await schedules.update(task.id, { authorized_tools: [name] })).authorized_tools).toEqual([name])
      const granted = await prepare()
      expect(granted.names).toContain(name)
      expect(await granted.dispatch()).toMatchObject({ kind: 'completed', successful: true })
      onConnect = async () => { await schedules.update(task.id, { authorized_tools: [] }) }
      expect(await granted.dispatch()).toMatchObject({ kind: 'completed', executed: false })
      expect(calls).toBe(1)
      onConnect = undefined
      await connectors.write(saved.id, { confirm_mode: 'auto' })
      const automatic = await prepare()
      expect(automatic.names).toContain(name)
      expect(await automatic.dispatch()).toMatchObject({ kind: 'completed', successful: true })
      expect(calls).toBe(2)

      const fireAt = Date.now() + 60_000
      const once = await schedules.create({
        name: '一次性合成任务', execution_mode: 'instruction', payload: '查询地点',
        schedule_kind: 'once', start_at: new Date(fireAt).toISOString(), channels: ['web'],
      })
      expect((await schedules.claim(fireAt)).some(claim => claim.id === once.id)).toBe(true)
      expect(await read(ownerId, String(once.id))).toHaveProperty('error')
      const claimed = await prepare(once.id, true)
      expect(await claimed.dispatch()).toMatchObject({ kind: 'completed', successful: true })
      expect(calls).toBe(3)
    } finally { await runtime.close() }
  } finally { await rm(directory, { recursive: true, force: true }) }
})
