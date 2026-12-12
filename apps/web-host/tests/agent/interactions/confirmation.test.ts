import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Pool } from 'pg'
import type { RunIdentity } from '@gugu/core/agent'
import type { AgentDispatchLease } from '../../../src/modules/agent/run/dispatch.js'
import { createWebAgentConfirmationAuthorization, createWebAgentToolConfirmation } from '../../../src/modules/agent/tools/confirm.js'

const identity: RunIdentity = { ownerId: 'owner-a', sessionId: '7', runId: 'run-a' }
const lease: AgentDispatchLease = {
  identity, token: 'dispatch-token', fence: 4,
  input: { userMessageId: 9, locale: 'zh-CN', origin: null, accessVersion: 'a'.repeat(64), v: 2, source: 'web' },
  mode: 'start', cancelRequested: false,
}

test('IM 群聊仅允许已验证的主人确认 Shell 和生图，私人操作仍限私聊', () => {
  const make = (chatType: 'c2c' | 'group', platform: 'qq' | 'wechat', owner: boolean, action = 'delete_client') =>
    createWebAgentToolConfirmation({
      lease: { ...lease, input: { ...lease.input, v: 3, source: 'im', origin: null,
        im: { platform, botId: '1', chatType, chatId: chatType === 'group' ? 'test-group' : null, platformUserId: 'test-owner' } } },
      action, pool: {} as never, intents: {} as never, imOwnerAuthorized: owner,
      async authorize() { return null },
      async authorizeInTransaction() { return null },
      async describe() { return { summary: '删除测试联系人' } },
    })
  assert.ok(make('c2c', 'qq', true).gate)
  assert.throws(() => make('c2c', 'qq', false))
  assert.throws(() => make('group', 'qq', true))
  for (const name of ['shell', 'generate_image']) {
    assert.ok(make('group', 'qq', true, name).gate)
    assert.throws(() => make('group', 'qq', false, name))
    assert.throws(() => make('group', 'wechat', true, name))
  }
  assert.throws(() => make('c2c', 'wechat', true))
})

test('咕咕管理的技能直接删除要求事务内的账号与访问版本仍匹配当前 lease', async () => {
  const tx = {} as never
  let checked = 0
  let epoch: string | null = `12:${lease.input.accessVersion}`
  const confirmation = createWebAgentToolConfirmation({
    lease, action:'delete_skill', pool:{} as never, intents:{} as never,
    async authorize() { throw new Error('必须在业务事务内授权') },
    async authorizeInTransaction(candidate, binding) {
      assert.equal(candidate, tx)
      assert.equal(binding.ownerId, identity.ownerId)
      checked++
      return epoch
    },
    async describe() { throw new Error('直接删除不创建确认提示') },
  })
  const binding = { ...identity, roundId:'round-1', toolCallId:'call-1', toolName:'delete_skill', normalizedInputDigest:'d'.repeat(64) }
  const signal = new AbortController().signal
  assert.equal(await confirmation.authorizeDirect(tx, { ...binding, toolName:'delete_client' }, signal), false)
  assert.equal(await confirmation.authorizeDirect(tx, { ...binding, ownerId:'owner-b' }, signal), false)
  assert.equal(checked, 0)
  assert.equal(await confirmation.authorizeDirect(tx, binding, signal), true)
  epoch = `12:${'b'.repeat(64)}`
  assert.equal(await confirmation.authorizeDirect(tx, binding, signal), false)
  epoch = null
  assert.equal(await confirmation.authorizeDirect(tx, binding, signal), false)
  assert.equal(checked, 3)
})

test('可信确认只对当前活动 owner/run、账号和 fencing dispatch 返回授权版本', async () => {
  let queries = 0, accessReads = 0
  let user = { security_version: 12, is_active: true, account_status: 'active' }
  const authority = createWebAgentConfirmationAuthorization({
    pool: { query: (async (_query: string, values?: unknown[]) => {
      queries++
      assert.deepEqual(values, [identity.ownerId, identity.sessionId, identity.runId, lease.token, lease.fence])
      return { rows: [{ ...user }], rowCount: 1 } as never
    }) as Pool['query'] },
    lease,
    async accessVersion(candidate) { accessReads++; assert.deepEqual(candidate, identity); return 'provider-access-v1' },
  })
  const binding = { ownerId: identity.ownerId, sessionId: identity.sessionId, runId: identity.runId,
    roundId: 'round-1', toolCallId: 'call-1', toolName: 'delete_event', normalizedInputDigest: 'd'.repeat(64) }
  const signal = new AbortController().signal

  assert.equal(await authority.authorize({ ...binding, ownerId: 'owner-b' }, signal), null)
  assert.equal(queries, 0)
  user = { ...user, is_active: false }
  assert.equal(await authority.authorize(binding, signal), null)
  user = { ...user, is_active: true, account_status: 'suspended' }
  assert.equal(await authority.authorize(binding, signal), null)
  user = { ...user, account_status: 'active' }
  assert.equal(await authority.authorize(binding, signal), '12:provider-access-v1')
  assert.equal(queries, 3)
  assert.equal(accessReads, 1)

  const resumedLease = { ...lease, token: 'resumed-token', fence: lease.fence + 1 }
  const resumed = createWebAgentConfirmationAuthorization({
    pool: { query: (async (_query: string, values?: unknown[]) => {
      assert.deepEqual(values, [identity.ownerId, identity.sessionId, identity.runId, resumedLease.token, resumedLease.fence])
      return { rows: [{ ...user }], rowCount: 1 } as never
    }) as Pool['query'] },
    lease: resumedLease,
    async accessVersion() { return 'provider-access-v1' },
  })
  assert.equal(await resumed.authorize(binding, signal), '12:provider-access-v1')
})

test('可信确认授权尊重运行取消，不读取数据库或 Provider 版本', async () => {
  let reads = 0
  const authority = createWebAgentConfirmationAuthorization({
    pool: { async query() { reads++; return { rows: [], rowCount: 0 } as never } },
    lease,
    async accessVersion() { reads++; return 'provider-access-v1' },
  })
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(authority.authorize({ ownerId: identity.ownerId, sessionId: identity.sessionId,
    runId: identity.runId, roundId: 'round-1', toolCallId: 'call-1', toolName: 'delete_event',
    normalizedInputDigest: 'd'.repeat(64) }, controller.signal), { name: 'AbortError' })
  assert.equal(reads, 0)
})

test('WebHost 保存单次 MCP 确认，绑定当前会话运行和连接器', async () => {
  const otherRun = { ...identity, runId: 'other-run' }
  const client = { async query() {}, release() {} }
  let saved: import('../../../src/modules/agent/interactions/prompts.js').TrustedPromptIntent | undefined
  let allowed = true
  const confirmation = createWebAgentToolConfirmation({
    lease,
    action: 'call_mcp_tool',
    pool: { async connect() { return client } } as unknown as Pool,
    intents: {
      async saveIntent(_client: unknown, candidate: RunIdentity, _request: unknown, intent: typeof saved) {
        assert.deepEqual(candidate, identity)
        saved = intent
      },
      async loadOperation() { return saved?.kind === 'confirmation' ? saved.operation : null },
    } as never,
    async authorize() { return allowed ? 'run-epoch' : null },
    async authorizeInTransaction() { return allowed ? 'run-epoch' : null },
    async describe(_binding, snapshot) { return { summary: snapshot.displaySummary! } },
  })
  const call = { id: 'call-a', name: 'mcp_places_lookup', input: { query: '合成地点' } }
  const scope = { identity, roundId: 'round-a', resolution: null, signal: new AbortController().signal,
    async execute(): Promise<never> { throw new Error('确认不执行工具') } }
  const snapshot = { targetRefs: { mcp_server: ['server-a'] }, targetsDigest: 'a'.repeat(64),
    versionsDigest: 'b'.repeat(64), displaySummary: '调用 MCP 工具「mcp_places_lookup」' }
  const result = await confirmation.gate.prepare(call, scope, 'args-a', snapshot)
  assert.equal(result.ok, true)
  assert.equal(saved?.kind, 'confirmation')
  if (saved?.kind !== 'confirmation') throw new Error('未保存 MCP 确认')
  assert.deepEqual(saved.targets, { mcp_server: ['server-a'] })
  assert.equal(saved.operation?.intent.binding.normalizedInputDigest, 'args-a')
  assert.equal(saved.operation?.intent.binding.toolName, call.name)
  assert.equal((await confirmation.gate.prepare(call, { ...scope, identity: otherRun }, 'args-a', snapshot)).ok, false)
  allowed = false
  assert.equal((await confirmation.gate.prepare(call, scope, 'args-a', snapshot)).ok, false)
})
