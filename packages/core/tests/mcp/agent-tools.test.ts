import { describe, expect, it } from 'vitest'
import { createMcpAgentToolPorts } from '../../src/mcp/agent-tools.js'

describe('共享 MCP ToolPort', () => {
it('暴露 owner 工具并将外呼不确定状态保留为 unknown', async () => {
  const identity = { ownerId: 'owner-a', sessionId: 'session-a', runId: 'run-a' }
  let calls = 0
  let baseDispatches = 0
  const ports = createMcpAgentToolPorts({
    base: {
      async capabilities() { return [] },
      tools: {
        async plan() { return { mode: 'parallel' as const, maxConcurrency: 1 } },
        async dispatch() { baseDispatches++; return { kind: 'completed' as const, value: null, successful: true, mutated: false } },
        async reconcile() { return { kind: 'unknown' as const } },
      },
    },
    async directory(owner) {
      expect(owner).toBe('owner-a')
      return [{ name: 'mcp_places_lookup', description_short: '查地点', description: '查询地点',
        input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        server_id: 'server-a', server_name: 'places', tool_name: 'lookup' }]
    },
    runtime: { async dispatchForAgent(owner, server, name, args) {
      calls++
      expect([owner, server, name, args]).toEqual(['owner-a', 'server-a', 'mcp_places_lookup', { query: 'nearby' }])
      return { uncertain: true }
    } },
    async authorize(candidate, name) { return candidate.ownerId === 'owner-a' && name === 'mcp_places_lookup' },
  })
  const definitions = await ports.capabilities(identity)
  expect(definitions.map(tool => tool.name)).toEqual(['mcp_places_lookup'])
  const result = await ports.tools.dispatch({ id: 'call-a', name: 'mcp_places_lookup', input: { query: 'nearby' } }, {
    identity, roundId: 'round-a', signal: new AbortController().signal,
    async execute() { throw new Error('MCP 不应绕过专用 runtime') }, resolution: null,
  })
  expect(result).toEqual({ kind: 'unknown' })
  expect(await ports.tools.reconcile({ id: 'call-a', name: 'mcp_places_lookup', input: { query: 'nearby' } },
    { ...identity, roundId: 'round-a' })).toEqual({ kind: 'unknown' })
  expect(calls).toBe(1)
  expect(baseDispatches).toBe(0)
})
})

it('逐次确认绑定参数和连接器版本，外呼前复核权限并消费回执', async () => {
  const identity = { ownerId: 'owner-a', sessionId: 'session-a', runId: 'run-a' }
  const call = { id: 'call-a', name: 'mcp_places_lookup', input: { query: 'nearby' } }
  const scope = {
    identity, roundId: 'round-a', signal: new AbortController().signal,
    async execute(): Promise<never> { throw new Error('不应走通用执行器') },
    resolution: null,
  }
  const binding = { ...identity, roundId: scope.roundId, toolCallId: call.id, toolName: call.name }
  let snapshotKey = ''
  let version = 'one'
  let parentAutoApprove = false
  let beforeExternal = () => {}
  let allowed = true
  let claimed = false
  let dispatched = 0
  const ports = createMcpAgentToolPorts({
    base: {
      async capabilities() { return [] },
      tools: {
        async dispatch() { throw new Error('不应走内置工具') },
        async reconcile() { return { kind: 'unknown' } },
      },
    },
    async directory() {
      return [{
        name: call.name, description_short: '查地点', description: '查询地点',
        input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        server_id: 'server-a', server_name: 'places', tool_name: 'lookup',
      }]
    },
    async authorize() { return allowed },
    runtime: {
      async dispatchForAgent(_owner, _server, _name, _args, _signal, authorize) {
        beforeExternal()
        if (!await authorize?.()) return { error: '权限已撤销', executed: false }
        dispatched++
        return { result: 'ok' }
      },
    },
    confirmation: {
      async readPolicy() { return { mode: 'confirm_all', version, parentAutoApprove } },
      gate: {
        async prepare(original, _scope, inputDigest, snapshot) {
          snapshotKey = inputDigest + snapshot.versionsDigest
          return { ok: true, value: { id: 'interaction', kind: 'confirmation', toolCall: original } }
        },
        async verify(_original, _scope, inputDigest, snapshot) {
          if (snapshotKey !== inputDigest + snapshot.versionsDigest) return { ok: false, code: 'confirmation_rejected' }
          return { ok: true, value: {
            binding: { ...binding, normalizedInputDigest: inputDigest },
            intentId: 'intent', operationId: 'operation', interactionId: 'interaction', receiptId: 'receipt',
            purpose: 'action', action: 'call_mcp_tool', targetsDigest: snapshot.targetsDigest,
            versionsDigest: snapshot.versionsDigest, authorizationEpoch: 'epoch', expiresAt: 100,
          } }
        },
      },
      async claim() {
        if (claimed) return false
        claimed = true
        return true
      },
    },
  })
  expect((await ports.tools.dispatch(call, scope)).kind).toBe('waiting')
  expect(dispatched).toBe(0)
  const approved = { ...scope, resolution: { status: 'confirmed' as const, receiptId: 'receipt', interactionId: 'interaction', value: null } }
  await ports.tools.dispatch({ ...call, input: { query: 'changed' } }, approved)
  version = 'two'
  await ports.tools.dispatch(call, approved)
  version = 'one'
  allowed = false
  await ports.tools.dispatch(call, approved)
  expect(dispatched).toBe(0)
  allowed = true
  await ports.tools.dispatch(call, approved)
  await ports.tools.dispatch(call, approved)
  expect(dispatched).toBe(1)

  parentAutoApprove = true
  const automaticCall = { ...call, id: 'call-auto' }
  expect(await ports.tools.dispatch(automaticCall, scope)).toMatchObject({ kind: 'completed', successful: true })
  expect(dispatched).toBe(2)
  beforeExternal = () => { allowed = false }
  await ports.tools.dispatch({ ...automaticCall, id: 'call-revoked' }, scope)
  expect(dispatched).toBe(2)
})
