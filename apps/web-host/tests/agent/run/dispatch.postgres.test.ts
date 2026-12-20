import { conversationMessageOrigin } from '../../../../../packages/database/src/migrations/0079_conversation_message_origin.js'
import { Kysely, PostgresDialect } from 'kysely'
import type { Database } from "@gugu/core/data"
import { createPostgresSessionDelivery } from '../../../src/modules/agent/tools/session-delivery.js'

import { createPostgresAgentConversationSessionsReader } from '@gugu/core/agent-sessions'

import { checkpointContextSql } from '../../helpers/checkpoint-schema.js'
import { createPostgresCurrentTurnReader } from '../../../src/modules/agent/context/source.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Pool } from 'pg'
import { withPostgresTransaction } from '../../../src/adapters/database/postgres-transaction.js'
import { lockAgentRunSession } from '../../../src/modules/agent/run/start.js'
import { createPostgresAgentExecutionPhaseReader, createPostgresAgentActiveStatusReader, createPostgresAgentDispatch, enqueueAgentRunLocked } from '../../../src/modules/agent/run/dispatch.js'
import { createImHostScans } from '../../../src/modules/im/gateway/host-scans.js'
import { createPostgresAgentRunLeasePort } from '../../../src/modules/agent/run/lease.js'
import { subagentDeliverySchema } from '../../../../../packages/database/src/shared/subagent-deliveries.js'
import { agentInboxSchema } from '../../../../../packages/database/src/shared/agent-inbox.js'
import { subagentWaitSchema } from '../../../../../packages/database/src/shared/subagent-waits.js'
import { createAgentRunCodec } from '@gugu/core/agent/run/codec'
import { canonicalizeMessage, renderCanonicalEvents } from '@gugu/core/agent'
import { materializeOwnedWebMessage } from '../../../src/modules/agent/context/message.js'
import type { RunCheckpoint } from '@gugu/core/agent'

test('聊天运行定位限定 owner，区分不存在、空闲及运行中会话', async () => {
  let rows: Array<{ run_id: string | null }> = []
  const calls: unknown[][] = []
  const pool = { async query(_sql: string, args: unknown[]) { calls.push(args); return { rows } } }
  const dispatch = createPostgresAgentDispatch(pool as never, 'synthetic-key')
  assert.equal(await dispatch.active('owner-a', 1), null)
  rows = [{ run_id: null }]
  assert.deepEqual(await dispatch.active('owner-a', 1), { identity: null })
  rows = [{ run_id: 'run-a' }]
  assert.deepEqual(await dispatch.active('owner-a', 1), { identity: { ownerId: 'owner-a', sessionId: '1', runId: 'run-a' } })
  assert.deepEqual(calls, [['owner-a', 1], ['owner-a', 1], ['owner-a', 1]])
  await assert.rejects(dispatch.active('owner-a', 0))
})

test('外部暂存前的 lease 检查绑定 owner、run、token 和 fencing 值', async () => {
  let rowCount = 1
  const calls: unknown[][] = []
  const pool = { async query(_sql: string, args: unknown[]) { calls.push(args); return { rows: [], rowCount } } }
  const dispatch = createPostgresAgentDispatch(pool as never, 'synthetic-key')
  const lease = { identity: { ownerId: 'owner-a', sessionId: '4', runId: 'run-a' }, token: 'lease-token', fence: 7, mode: 'start', cancelRequested: false,
    input: { v: 2, source: 'web', userMessageId: 1, locale: 'zh-CN', origin: null, accessVersion: 'a'.repeat(64) } } as const
  assert.equal(await dispatch.isCurrent(lease), true)
  assert.deepEqual(calls, [['owner-a', 4, 'run-a', 'lease-token', 7, true]])
  rowCount = 0
  assert.equal(await dispatch.isCurrent(lease), false)
  assert.equal(calls.length, 2)
  assert.equal(await dispatch.isCurrent({ ...lease, fence: 0 }), false)
  assert.equal(calls.length, 2)
})
const url = process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('重建可读取已选中的租约，执行须等待会话活跃且仍复查 fencing', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `dispatch_gate_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer,user_id uuid,active_run_id text);
      CREATE TABLE agent_run_dispatch(user_id uuid,session_id integer,run_id text,state text,token text,fence bigint,lease_expires_at timestamptz)`)
    const ownerId = randomUUID()
    await pool.query('INSERT INTO conversation_sessions VALUES (4,$1,NULL)', [ownerId])
    await pool.query("INSERT INTO agent_run_dispatch VALUES ($1,4,'run-a','selected','lease-token',7,clock_timestamp()+interval '1 minute')", [ownerId])
    const lease = { identity: { ownerId, sessionId: '4', runId: 'run-a' }, token: 'lease-token', fence: 7, mode: 'start', cancelRequested: false,
      input: { v: 2, source: 'web', userMessageId: 1, locale: 'zh-CN', origin: null, accessVersion: 'a'.repeat(64) } } as const
    const dispatch = createPostgresAgentDispatch(pool, 'synthetic-key')
    assert.equal(await dispatch.isCurrent(lease, { requireActiveRun: false }), true)
    assert.equal(await dispatch.isCurrent(lease), false)
    assert.equal(await dispatch.isCurrent({ ...lease, fence: 6 }, { requireActiveRun: false }), false)
    await pool.query("UPDATE conversation_sessions SET active_run_id='run-a'")
    assert.equal(await dispatch.isCurrent(lease), true)
    await pool.query("UPDATE agent_run_dispatch SET state='done'")
    assert.equal(await dispatch.isCurrent(lease, { requireActiveRun: false }), false)
    assert.equal(await dispatch.isCurrent(lease), false)
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
const interactionTables = `CREATE TABLE agent_run_interaction_receipts(user_id uuid,session_id integer,run_id text,receipt text,created_at timestamptz DEFAULT clock_timestamp(),PRIMARY KEY(user_id,session_id,run_id,receipt));
      CREATE TABLE interaction_prompts(id integer PRIMARY KEY,user_id uuid,session_id integer,kind text,schema_json jsonb,status text,expires_at timestamptz);
      CREATE TABLE agent_interaction_bindings(user_id uuid,session_id integer,run_id text,prompt_id integer);
      CREATE TABLE agent_interaction_resumes(user_id uuid,session_id integer,run_id text,prompt_id integer,interaction_id text,receipt text,created_at timestamptz,completed_at timestamptz,claim_token text,claim_expires_at timestamptz,PRIMARY KEY(user_id,session_id,run_id,prompt_id));`


test('刷新时的活跃状态与 SSE 运行定位一致，并隔离 owner', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `active_${randomUUID().replaceAll('-', '')}`, admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer PRIMARY KEY,user_id uuid,active_run_id text);
      CREATE TABLE agent_run_dispatch(user_id uuid,session_id integer,run_id text,state text);
      CREATE TABLE agent_run_checkpoints(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz,sequence bigint DEFAULT 6,PRIMARY KEY(user_id,session_id,run_id));
      ${checkpointContextSql};
      CREATE TABLE agent_interaction_resumes(user_id uuid,session_id integer,run_id text,completed_at timestamptz)`)
    const owner = randomUUID(), other = randomUUID(), dispatch = createPostgresAgentDispatch(pool, 'synthetic-key')
    const readActiveStatuses = createPostgresAgentActiveStatusReader(pool)
    await pool.query('INSERT INTO conversation_sessions VALUES (1,$1,NULL),(2,$2,NULL)', [owner, other])
    assert.deepEqual(await readActiveStatuses([1, 2, 3], owner), new Map([[1, false]]))
    assert.equal(await dispatch.active(other, 1), null)
    assert.deepEqual(await dispatch.active(owner, 1), { identity: null })
    await pool.query("INSERT INTO agent_run_checkpoints (user_id,session_id,run_id,status,updated_at) VALUES ($1,1,'waiting','waiting',clock_timestamp())", [owner])
    assert.equal((await dispatch.active(owner, 1))?.identity?.runId, 'waiting')
    assert.equal((await readActiveStatuses([1], owner)).get(1), true)
    const waiting = { ownerId: owner, sessionId: '1', runId: 'waiting' }
    assert.deepEqual(await dispatch.readStreamCheckpoint(waiting), { status: 'waiting', sequence: 6 })
    await pool.query("INSERT INTO agent_interaction_resumes VALUES ($1,1,'waiting',NULL)", [owner])
    assert.deepEqual(await dispatch.readStreamCheckpoint(waiting), { status: 'running', sequence: 6 })
    await pool.query("INSERT INTO agent_run_dispatch VALUES ($1,1,'selected','selected')", [owner])
    assert.equal((await dispatch.active(owner, 1))?.identity?.runId, 'selected')
    assert.equal((await readActiveStatuses([1], owner)).get(1), true)
    await pool.query("UPDATE conversation_sessions SET active_run_id='running' WHERE id=1")
    assert.equal((await dispatch.active(owner, 1))?.identity?.runId, 'running')
    await pool.query("UPDATE agent_run_checkpoints SET status='completed' WHERE run_id='waiting'")
    assert.deepEqual(await dispatch.readStreamCheckpoint(waiting), { status: 'completed', sequence: 6 })
    assert.equal((await dispatch.active(owner, 1, 'waiting'))?.identity?.runId, 'waiting')
    assert.equal(await dispatch.active(other, 1, 'waiting'), null)
    assert.equal(await dispatch.active(owner, 2, 'waiting'), null)
    // 终态与 SSE final 已提交，调度和会话记录仍可能指向旧 run。
    await pool.query(`INSERT INTO agent_run_checkpoints (user_id,session_id,run_id,status,updated_at)
      VALUES ($1,1,'running','completed',clock_timestamp()),($1,1,'selected','running',clock_timestamp())`, [owner])
    assert.equal((await dispatch.active(owner, 1))?.identity?.runId, 'selected')
    assert.equal((await readActiveStatuses([1], owner)).get(1), true)
    await pool.query("UPDATE agent_run_checkpoints SET status='completed' WHERE run_id='selected'")
    assert.equal((await readActiveStatuses([1], owner)).get(1), false)
    assert.deepEqual(await dispatch.active(owner, 1), { identity: null })
    assert.equal((await dispatch.active(owner, 1, 'selected'))?.identity?.runId, 'selected')
  } finally { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
})

test('调度租约并发仅一人选中，过期只接管原 run，密文绑定 owner 和消息', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `dispatch_${randomUUID().replaceAll('-', '')}`, admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer PRIMARY KEY,user_id uuid NOT NULL,execution_state text NOT NULL DEFAULT 'idle',active_run_id text,pending_message_count integer NOT NULL DEFAULT 0);
      CREATE TABLE conversation_messages(id integer PRIMARY KEY,session_id integer,role text,run_outcome jsonb,run_id text,content_json jsonb,content text,files jsonb,references_json jsonb,created_at timestamptz);
      CREATE TABLE agent_run_leases(user_id uuid,session_id integer,run_id text,token text,fence bigint,expires_at timestamptz,created_at timestamptz,updated_at timestamptz,PRIMARY KEY(user_id,session_id));
      CREATE TABLE agent_run_checkpoints(user_id uuid,session_id integer,run_id text,status text,phase text DEFAULT 'idle',PRIMARY KEY(user_id,session_id,run_id));
      ${checkpointContextSql};
      CREATE TABLE agent_run_startups(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz);
      ${interactionTables}
      CREATE TABLE agent_run_dispatch(sequence bigserial PRIMARY KEY,user_id uuid,session_id integer,run_id text,state text,message_id integer,nonce bytea,payload bytea,request_expires_at timestamptz,token text,fence bigint NOT NULL DEFAULT 0,lease_expires_at timestamptz,cancel_requested boolean NOT NULL DEFAULT false,blocked_reason text,UNIQUE(user_id,session_id,run_id));
      CREATE UNIQUE INDEX uq_selected ON agent_run_dispatch(user_id,session_id) WHERE state='selected'`)
    const owner = randomUUID(), other = randomUUID(), identity = { ownerId: owner, sessionId: '1', runId: 'run-one' }
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (1,$1),(2,$2)', [owner, other])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (9,1,'user'),(10,1,'user'),(11,2,'user')")
    const add = (runId: string, userMessageId: number) => withPostgresTransaction(pool, async client => {
      const id = { ...identity, runId }; assert.equal(await lockAgentRunSession(client, id), true)
      await enqueueAgentRunLocked(client, 'synthetic-key', id, { userMessageId, locale: 'zh-CN', origin: 'client-opaque', accessVersion: 'a'.repeat(64), v: 2, source: 'web' }, 60)
    })
    await add('run-one', 9); await add('run-two', 10)
    await add('run-one', 9)
    await assert.rejects(add('run-one', 10), /调度身份冲突/)
    await assert.rejects(add('wrong-message', 11), /调度消息不存在/)
    const stored = await pool.query('SELECT state,payload FROM agent_run_dispatch ORDER BY sequence')
    assert.deepEqual(stored.rows.map(row => row.state), ['selected', 'queued'])
    assert.equal(stored.rows[0].payload.includes(Buffer.from('client-opaque')), false)
    assert.equal((await pool.query('SELECT pending_message_count FROM conversation_sessions WHERE id=1')).rows[0].pending_message_count, 1)
    await pool.query(subagentDeliverySchema('bytea'))
    await pool.query(subagentWaitSchema)
    await pool.query('ALTER TABLE agent_subagent_waits ADD COLUMN deadline_ms bigint')
    await pool.query(agentInboxSchema('bytea'))
    const service = createPostgresAgentDispatch(pool, 'synthetic-key', 1000, ['web'], { subagentWaits: true })
    assert.deepEqual(await service.listReady(), [{ ownerId: owner, sessionId: '1' }])
    const foreign = { ownerId: other, sessionId: '2', runId: 'foreign-run' }
    await withPostgresTransaction(pool, async client => {
      assert.equal(await lockAgentRunSession(client, foreign), true)
      await enqueueAgentRunLocked(client, 'synthetic-key', foreign, { userMessageId: 11, locale: null, origin: null, accessVersion: 'b'.repeat(64), v: 2, source: 'web' }, 60)
    })
    await pool.query("UPDATE agent_run_dispatch SET nonce=(SELECT nonce FROM agent_run_dispatch WHERE run_id='run-one'),payload=(SELECT payload FROM agent_run_dispatch WHERE run_id='run-one') WHERE run_id='foreign-run'")
    await assert.rejects(service.claim(other, '2'), /无法安全解密/)
    const attempts = await Promise.all([service.claim(owner, '1'), service.claim(owner, '1')])
    const first = attempts.find(Boolean)!
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), false)
    assert.equal(attempts.filter(Boolean).length, 1); assert.equal(first.identity.runId, 'run-one'); assert.equal(first.input.userMessageId, 9); assert.equal(first.mode, 'start')
    assert.deepEqual(await service.requestCancel(owner, '1'), identity)
    assert.equal((await pool.query("SELECT cancel_requested FROM agent_run_dispatch WHERE run_id='run-two'")).rows[0].cancel_requested, false)
    assert.equal(await service.claim(other, '1'), null)
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'")
    const recovered = await service.claim(owner, '1')
    assert.equal(recovered?.identity.runId, 'run-one'); assert.equal(recovered?.fence, first.fence + 1)
    assert.equal(recovered?.cancelRequested, true)
    await pool.query("INSERT INTO agent_run_startups VALUES ($1,1,'run-one','pending',clock_timestamp())", [owner])
    assert.equal(await service.failStart(first), false)
    assert.equal((await pool.query("SELECT status FROM agent_run_startups WHERE run_id='run-one'")).rows[0].status, 'pending')
    await pool.query("DELETE FROM agent_run_startups WHERE run_id='run-one'")
    assert.equal(await service.renew(first), false); assert.equal(await service.renew(recovered!), true)
    const badCore = createPostgresAgentRunLeasePort(pool, { dispatchLease: () => first })
    assert.equal(await badCore.acquire(identity), null)
    const goodCore = createPostgresAgentRunLeasePort(pool, { dispatchLease: () => recovered })
    const coreLease = await goodCore.acquire(identity)
    assert.ok(coreLease)
    assert.equal(await service.finish(recovered!), false)
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'")
    assert.equal(await service.renew(recovered!), false)
    assert.equal(await service.claim(owner, '1'), null)
    assert.equal(await service.settleExpired(owner, '1'), false)
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), false)
    await goodCore.release(identity, coreLease)
    // 后半段检查尚未回答的交互；取消请求本身会唤醒等待中的 Run。
    await pool.query("UPDATE agent_run_dispatch SET cancel_requested=false WHERE run_id='run-one'")
    await pool.query("INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status) VALUES ($1,1,'run-one','waiting')", [owner])
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'")
    assert.equal(await service.claim(owner, '1'), null)
    await pool.query(`INSERT INTO agent_subagent_deliveries
      (owner_id,parent_session_id,parent_run_id,call_id,child_id,child_run_id,request_digest,status,updated_at)
      VALUES($1,'1','run-one','first','abcdef01','child-first','digest','queued','now'),
            ($1,'1','run-one','other','abcdef02','child-other','digest','queued','now')`, [owner])
    await pool.query(`INSERT INTO agent_subagent_waits VALUES($1,'1','run-one','abcdef01')`, [owner])
    const complete = (childId: string) => pool.query(`UPDATE agent_subagent_deliveries
      SET status='completed',nonce=decode('00','hex'),payload=decode('00','hex') WHERE owner_id=$1 AND child_id=$2`, [owner, childId])
    await complete('abcdef02')
    assert.equal(await service.claim(owner, '1'), null)
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), false)
    await pool.query(`UPDATE agent_subagent_waits SET deadline_ms=(extract(epoch FROM clock_timestamp()) * 1000)::bigint + 60000 WHERE owner_id=$1`, [owner])
    assert.ok((await service.subagentWaitDelay(identity))! > 0)
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), false)
    await pool.query('UPDATE agent_subagent_waits SET deadline_ms=1 WHERE owner_id=$1', [owner])
    assert.equal(await service.subagentWaitDelay(identity), 0)
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), true)
    await pool.query('UPDATE agent_subagent_waits SET deadline_ms=NULL WHERE owner_id=$1', [owner])
    await complete('abcdef01')
    assert.equal((await service.listReady()).some(item => item.ownerId === owner), true)
    const awakened = await service.claim(owner, '1')
    assert.equal(awakened?.identity.runId, 'run-one')
    assert.equal(awakened?.mode, 'resume')
    assert.equal(awakened?.resolution, undefined)
    await pool.query(`DELETE FROM agent_subagent_waits WHERE owner_id=$1`, [owner])
    await pool.query(`UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'`)
    await pool.query(`UPDATE agent_subagent_deliveries SET consumed_checkpoint_version=3 WHERE owner_id=$1`, [owner])
    await pool.query(`INSERT INTO agent_inbox_waits VALUES($1,'1','run-one')`, [owner])
    assert.equal(await service.claim(owner, '1'), null)
    await pool.query(`INSERT INTO agent_inbox_messages
      (owner_id,sender_session_id,sender_run_id,recipient_session_id,recipient_run_id,call_id,message_id,nonce,payload)
      VALUES($1,'2','child-first','1','run-one','progress','message-id',decode('00','hex'),decode('00','hex'))`, [owner])
    assert.equal((await service.claim(owner, '1'))?.mode, 'resume')
    await pool.query(`DELETE FROM agent_inbox_waits WHERE owner_id=$1`, [owner])
    await pool.query(`UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'`)
    await pool.query("UPDATE agent_run_checkpoints SET status='running' WHERE run_id='run-one'")
    const im = { ownerId: owner, sessionId: '5', runId: 'im-waiting' }
    const imDispatch = createPostgresAgentDispatch(pool, 'synthetic-key', 1000, ['im'], { subagentWaits: true })
    await pool.query('CREATE TABLE gugu_im_inbound_receipts(user_id uuid,session_id integer,run_id text,state text)')
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (5,$1)', [owner])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (15,5,'user')")
    await withPostgresTransaction(pool, async client => {
      assert.equal(await lockAgentRunSession(client, im), true)
      await enqueueAgentRunLocked(client, 'synthetic-key', im, { v: 3, source: 'im', userMessageId: 15,
        locale: null, origin: null, accessVersion: 'a'.repeat(64), im: { platform: 'telegram', botId: '1',
          chatType: 'c2c', chatId: null, platformUserId: '202' } }, 60)
    })
    await pool.query("INSERT INTO gugu_im_inbound_receipts VALUES($1,5,'im-waiting','dispatched')", [owner])
    await pool.query("INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status,phase) VALUES($1,5,'im-waiting','waiting','decision')", [owner])
    await pool.query(`INSERT INTO agent_subagent_deliveries
      (owner_id,parent_session_id,parent_run_id,call_id,child_id,child_run_id,request_digest,status,updated_at)
      VALUES($1,'5','im-previous','im-start','abcdef03','im-child','digest','queued','now'),
        ($1,'5','im-waiting','im-start-2','abcdef04','im-child-2','digest','queued','now')`, [owner])
    await pool.query("INSERT INTO agent_inbox_waits VALUES($1,'5','im-waiting')", [owner])
    const imLeases: Awaited<ReturnType<typeof imDispatch.claim>>[] = []
    const imScan = createImHostScans({ pool, secretKey: 'synthetic-key',
      async kick(ownerId, sessionId) { imLeases.push(await imDispatch.claim(ownerId, sessionId)) }, async recover() {} })
    try {
      const signal = new AbortController().signal
      await imScan.scanDispatch(signal)
      assert.equal(imLeases.length, 0)
      assert.equal(await imDispatch.claim(owner, '5'), null)
      await complete('abcdef03')
      await imScan.scanDispatch(signal)
      assert.equal(imLeases.length, 0)
      assert.equal(await imDispatch.claim(owner, '5'), null)
      await complete('abcdef04')
      assert.equal(await service.claim(owner, '5'), null)
      await imScan.scanDispatch(signal)
      await imScan.close()
      assert.equal(imLeases.length, 1)
      assert.deepEqual(imLeases[0]?.identity, im)
      assert.equal(imLeases[0]?.mode, 'resume')
      assert.equal(imLeases[0]?.resolution, undefined)
    } finally { await imScan.close() }
    const resumed = await service.claim(owner, '1')
    assert.equal(resumed?.mode, 'resume')
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second',request_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'")
    const expiredResume = await service.claim(owner, '1')
    assert.equal(expiredResume?.mode, 'resume')
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-one'")
    assert.equal(await service.settleExpired(owner, '1'), false)
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='run-two'")).rows[0].state, 'queued')
    await pool.query("UPDATE agent_run_dispatch SET request_expires_at=clock_timestamp()+interval '1 minute' WHERE run_id='run-one'")
    const settled = await service.claim(owner, '1')
    assert.ok(settled)
    await pool.query("UPDATE agent_run_checkpoints SET status='completed' WHERE run_id='run-one'")
    assert.equal(await service.finish(resumed!), false)
    assert.equal(await service.finish(settled), true)
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='run-two'")).rows[0].state, 'selected')
    assert.equal((await pool.query('SELECT pending_message_count FROM conversation_sessions WHERE id=1')).rows[0].pending_message_count, 0)
    const second = await service.claim(owner, '1')
    assert.equal(second?.identity.runId, 'run-two')
    await pool.query("INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status) VALUES ($1,1,'run-two','waiting')", [owner])
    assert.equal(await service.settleExpired(owner, '1'), false)
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='run-two'")
    assert.equal(await service.settleExpired(other, '1'), false)
    assert.equal(await service.settleExpired(owner, '1'), false)
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='run-two'")).rows[0].state, 'selected')
    await pool.query("UPDATE agent_run_dispatch SET request_expires_at=clock_timestamp()-interval '1 second' WHERE run_id IN ('run-one','run-two')")
    assert.equal((await service.listReady()).some(item => item.ownerId === owner && item.sessionId === '1'), true)
    const cleanup = await Promise.all([service.settleExpired(owner, '1'), service.settleExpired(owner, '1')])
    assert.equal(cleanup.filter(Boolean).length, 1)
    const retained = await pool.query("SELECT run_id,octet_length(payload) AS size FROM agent_run_dispatch WHERE run_id IN ('run-one','run-two') ORDER BY run_id")
    assert.equal(retained.rows[0].size, 0)
    assert.ok(retained.rows[1].size > 0) // waiting 仍需恢复材料。
    assert.equal((await pool.query('SELECT count(*)::int AS count FROM conversation_messages WHERE id IN (9,10)')).rows[0].count, 2)
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (3,$1)', [owner])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (12,3,'user'),(13,3,'user')")
    await pool.query(`UPDATE conversation_messages SET role='system',run_id='expired',
      content_json='{"kind":"subagent_background_wake"}'::jsonb WHERE id=12`)
    const readWake = createPostgresCurrentTurnReader(pool, '12', async () => {
      throw new Error('内部唤醒不能经过用户消息解析')
    })
    const wakeIdentity = { ownerId: owner, sessionId: '3', runId: 'expired' }
    assert.match((await readWake(wakeIdentity)).extraReminder ?? '', /子任务/)
    await assert.rejects(readWake({ ...wakeIdentity, runId: 'unrelated-run' }))
    await assert.rejects(readWake({ ...wakeIdentity, ownerId: randomUUID() }))

    await pool.query("INSERT INTO agent_run_startups VALUES ($1,3,'expired','pending',now()),($1,3,'after-expired','pending',now())", [owner])
    for (const [runId, userMessageId] of [['expired', 12], ['after-expired', 13]] as const) {
      const id = { ownerId: owner, sessionId: '3', runId }
      await withPostgresTransaction(pool, async client => { assert.equal(await lockAgentRunSession(client, id), true); await enqueueAgentRunLocked(client, 'synthetic-key', id, { userMessageId, locale: null, origin: null, accessVersion: 'a'.repeat(64), v: 2, source: 'web' }, 60) })
    }
    await pool.query("UPDATE agent_run_dispatch SET request_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='expired'")
    const expiry = await Promise.all([service.settleExpired(owner, '3'), service.settleExpired(owner, '3')])
    assert.equal(expiry.filter(Boolean).length, 1)
    const outcome = (await pool.query('SELECT run_outcome FROM conversation_messages WHERE id=12')).rows[0].run_outcome
    assert.equal(outcome.status, 'failed'); assert.equal(outcome.runId, 'expired'); assert.equal(outcome.errorCode, 'dispatch_expired')
    const expiredRow = (await pool.query("SELECT state,octet_length(payload) AS size FROM agent_run_dispatch WHERE run_id='expired'")).rows[0]
    assert.deepEqual(expiredRow, { state: 'done', size: 0 })
    assert.equal((await pool.query("SELECT status FROM agent_run_startups WHERE run_id='expired'")).rows[0].status, 'failed')
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='after-expired'")).rows[0].state, 'selected')
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (4,$1)', [owner])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (14,4,'user')")
    const blockedId = { ownerId: owner, sessionId: '4', runId: 'blocked' }
    await withPostgresTransaction(pool, async client => { assert.equal(await lockAgentRunSession(client, blockedId), true); await enqueueAgentRunLocked(client, 'synthetic-key', blockedId, { userMessageId: 14, locale: null, origin: null, accessVersion: 'a'.repeat(64), v: 2, source: 'web' }, 60) })
    await pool.query("INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status) VALUES ($1,4,'blocked','running')", [owner])
    const original = await service.claim(owner, '4'); assert.ok(original)
    assert.equal(await service.setReconstructionStatus(original, 'version_conflict'), true)
    assert.equal(await service.setReconstructionStatus(original, null), false)
    assert.equal(await service.readReconstructionStatus(blockedId), 'version_conflict')
    assert.equal(await service.readReconstructionStatus({ ...blockedId, ownerId: other }), null)
    assert.equal(await service.claim(owner, '4'), null)
    assert.equal(await service.retryReconstruction({ ...blockedId, ownerId: other }), false)
    const retries = await Promise.all([service.retryReconstruction(blockedId), service.retryReconstruction(blockedId)])
    assert.equal(retries.filter(Boolean).length, 1)
    const resumedBlocked = await service.claim(owner, '4'); assert.equal(resumedBlocked?.mode, 'resume')
    assert.equal(await service.setReconstructionStatus(resumedBlocked!, 'unavailable'), true)
    await pool.query("UPDATE agent_run_dispatch SET lease_expires_at=clock_timestamp()-interval '1 second' WHERE run_id='blocked'")
    const automatic = await service.claim(owner, '4'); assert.equal(automatic?.mode, 'resume')
    assert.equal(await service.setReconstructionStatus(automatic!, null), true)
    assert.equal(await service.readReconstructionStatus(blockedId), null)
    assert.equal((await pool.query("SELECT status FROM agent_run_checkpoints WHERE run_id='blocked'")).rows[0].status, 'running')
  } finally { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
})

test('旧调度载荷在 Harness 活跃时不标记，释放后阻塞且保留密文和消息', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `dispatch_legacy_${randomUUID().replaceAll('-', '')}`, admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer PRIMARY KEY,user_id uuid NOT NULL,execution_state text NOT NULL DEFAULT 'idle',pending_message_count integer NOT NULL DEFAULT 0);
      CREATE TABLE conversation_messages(id integer PRIMARY KEY,session_id integer,role text,run_outcome jsonb,run_id text,content_json jsonb,content text,files jsonb,references_json jsonb,created_at timestamptz);
      CREATE TABLE agent_run_leases(user_id uuid,session_id integer,run_id text,expires_at timestamptz);
      CREATE TABLE agent_run_checkpoints(user_id uuid,session_id integer,run_id text,status text,PRIMARY KEY(user_id,session_id,run_id));
      ${checkpointContextSql};
      CREATE TABLE agent_run_startups(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz);
      ${interactionTables}
      CREATE TABLE agent_run_dispatch(sequence bigserial PRIMARY KEY,user_id uuid,session_id integer,run_id text,state text,message_id integer,nonce bytea,payload bytea,request_expires_at timestamptz,token text,fence bigint NOT NULL DEFAULT 0,lease_expires_at timestamptz,cancel_requested boolean NOT NULL DEFAULT false,blocked_reason text,UNIQUE(user_id,session_id,run_id))`)
    const owner = randomUUID(), id = { ownerId: owner, sessionId: '1', runId: 'legacy' }
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (1,$1)', [owner])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (9,1,'user')")
    await withPostgresTransaction(pool, async client => { assert.equal(await lockAgentRunSession(client, id), true); await enqueueAgentRunLocked(client, 'synthetic-key', id, { userMessageId: 9, locale: null, origin: null, accessVersion: 'a'.repeat(64) }, 60) })
    await pool.query("INSERT INTO agent_run_leases VALUES ($1,1,'legacy',clock_timestamp()+interval '1 minute')", [owner])
    const dispatch = createPostgresAgentDispatch(pool, 'synthetic-key', 1000)
    assert.equal(await dispatch.claim(owner, '1'), null)
    assert.equal((await pool.query('SELECT blocked_reason FROM agent_run_dispatch')).rows[0].blocked_reason, null)
    await pool.query('DELETE FROM agent_run_leases')
    assert.equal(await dispatch.claim(owner, '1'), null)
    const row = (await pool.query('SELECT state,blocked_reason,octet_length(payload) AS bytes FROM agent_run_dispatch')).rows[0]
    assert.equal(row.state, 'selected'); assert.equal(row.blocked_reason, 'version_conflict'); assert.ok(row.bytes > 0)
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM conversation_messages')).rows[0].n, 1)
    assert.deepEqual(await dispatch.listReady(), [])
  } finally { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
})

for (const prompt of [
  { kind: 'confirm', answer: { status: 'confirmed', option_id: 'confirm', confirm: 'true' }, status: 'confirmed' },
  { kind: 'choice', answer: { status: 'selected', option_id: 'option-a', value: 'option-a', text: '选项甲' }, status: 'answered' },
  { kind: 'question', answer: { status: 'selected', option_id: 'option-a', value: 'option-a', text: '选项甲' }, status: 'answered' },
]) test(`等待中的 ${prompt.kind} 只随同一 owner/run 的 dispatch lease 恢复，消费收据后才放行后续消息`, { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `dispatch_interaction_${randomUUID().replaceAll('-', '')}`, admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer PRIMARY KEY,user_id uuid NOT NULL,execution_state text NOT NULL DEFAULT 'idle',active_run_id text,pending_message_count integer NOT NULL DEFAULT 0);
      CREATE TABLE conversation_messages(id integer PRIMARY KEY,session_id integer,role text,run_outcome jsonb,run_id text,content_json jsonb,content text,files jsonb,references_json jsonb,created_at timestamptz);
      CREATE TABLE agent_run_leases(user_id uuid,session_id integer,run_id text,expires_at timestamptz);
      CREATE TABLE agent_run_checkpoints(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz DEFAULT clock_timestamp(),PRIMARY KEY(user_id,session_id,run_id));
      ${checkpointContextSql};
      CREATE TABLE agent_run_startups(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz);
      ${interactionTables}
      CREATE TABLE agent_run_dispatch(sequence bigserial PRIMARY KEY,user_id uuid,session_id integer,run_id text,state text,message_id integer,nonce bytea,payload bytea,request_expires_at timestamptz,token text,fence bigint NOT NULL DEFAULT 0,lease_expires_at timestamptz,cancel_requested boolean NOT NULL DEFAULT false,blocked_reason text,UNIQUE(user_id,session_id,run_id));
      CREATE UNIQUE INDEX uq_selected ON agent_run_dispatch(user_id,session_id) WHERE state='selected'`)
    const owner = randomUUID(), other = randomUUID(), identity = { ownerId: owner, sessionId: '1', runId: 'waiting-run' }
    await pool.query('INSERT INTO conversation_sessions(id,user_id) VALUES (1,$1)', [owner])
    await pool.query("INSERT INTO conversation_messages(id,session_id,role) VALUES (9,1,'user'),(10,1,'user')")
    const add = (runId: string, userMessageId: number) => withPostgresTransaction(pool, async client => {
      const target = { ...identity, runId }
      assert.equal(await lockAgentRunSession(client, target), true)
      await enqueueAgentRunLocked(client, 'synthetic-key', target, { userMessageId, locale: null, origin: null, accessVersion: 'a'.repeat(64), v: 2, source: 'web' }, 60)
    })
    await add('waiting-run', 9)
    await add('queued-run', 10)
    await pool.query("INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status) VALUES ($1,1,'waiting-run','waiting')", [owner])
    await pool.query("INSERT INTO interaction_prompts(id,user_id,session_id,kind,schema_json,status,expires_at) VALUES (5,$1,1,$2,$3,'resolved',clock_timestamp()+interval '5 minutes')", [owner, prompt.kind, JSON.stringify({ resolved_result: prompt.answer })])
    await pool.query("INSERT INTO agent_interaction_resumes(user_id,session_id,run_id,prompt_id,interaction_id,receipt,created_at) VALUES ($1,1,'waiting-run',5,'interaction-5','web-prompt:5',clock_timestamp())", [owner])
    const dispatch = createPostgresAgentDispatch(pool, 'synthetic-key', 1000)
    assert.deepEqual(await dispatch.listReady(), [{ ownerId: owner, sessionId: '1' }])
    assert.equal(await dispatch.claim(other, '1'), null)
    const lease = await dispatch.claim(owner, '1')
    assert.equal(lease?.identity.runId, 'waiting-run')
    assert.equal(lease?.mode, 'resume')
    assert.deepEqual(lease?.resolution, { interactionId: 'interaction-5', receiptId: 'web-prompt:5', status: prompt.status, value: prompt.kind === 'confirm' ? null : prompt.answer })
    assert.deepEqual(lease?.interactionResume && { promptId: lease.interactionResume.promptId, receipt: lease.interactionResume.receipt }, { promptId: 5, receipt: 'web-prompt:5' })
    await pool.query("UPDATE agent_interaction_resumes SET claim_expires_at=clock_timestamp()+interval '2 seconds' WHERE prompt_id=5")
    const beforeRenewal = (await pool.query<{ expires_at: Date }>("SELECT claim_expires_at AS expires_at FROM agent_interaction_resumes WHERE prompt_id=5")).rows[0]!.expires_at.getTime()
    assert.equal(await dispatch.renew(lease!), true)
    const afterRenewal = (await pool.query<{ expires_at: Date }>("SELECT claim_expires_at AS expires_at FROM agent_interaction_resumes WHERE prompt_id=5")).rows[0]!.expires_at.getTime()
    assert.ok(afterRenewal > beforeRenewal)
    assert.equal(await dispatch.claim(owner, '1'), null)
    await pool.query("INSERT INTO agent_run_interaction_receipts(user_id,session_id,run_id,receipt) VALUES ($1,1,'waiting-run','web-prompt:5')", [owner])
    assert.equal(await dispatch.finish(lease!), true)
    const resumed = await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='waiting-run'")
    assert.equal(resumed.rows[0].state, 'selected')
    const completed = await pool.query('SELECT completed_at,claim_token FROM agent_interaction_resumes WHERE prompt_id=5')
    assert.ok(completed.rows[0].completed_at); assert.equal(completed.rows[0].claim_token, null)
    assert.deepEqual(await dispatch.listReady(), [])
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='queued-run'")).rows[0].state, 'queued')
    // 模拟回答已消费、调度结算丢失，后续轮次正在等待另一项交互。
    await pool.query("UPDATE agent_interaction_resumes SET completed_at=NULL,created_at=clock_timestamp()-interval '3 minutes' WHERE prompt_id=5")
    assert.deepEqual(await dispatch.listReady(), [])
    assert.equal(await dispatch.settleExpired(owner, '1'), false)
    assert.equal((await pool.query("SELECT status FROM agent_run_checkpoints WHERE run_id='waiting-run'")).rows[0].status, 'waiting')
    // 终态已提交，进程在释放租约前退出。恢复时不得让旧运行一直占用会话。
    await pool.query("UPDATE agent_run_checkpoints SET status='completed' WHERE run_id='waiting-run'")
    await pool.query("UPDATE conversation_sessions SET execution_state='running',active_run_id='waiting-run' WHERE id=1")
    await pool.query("INSERT INTO agent_run_leases VALUES ($1,1,'waiting-run',clock_timestamp()+interval '1 minute')", [owner])
    assert.equal(await dispatch.settleExpired(owner, '1'), false)
    assert.equal((await pool.query('SELECT active_run_id FROM conversation_sessions WHERE id=1')).rows[0].active_run_id, 'waiting-run')
    await pool.query("UPDATE agent_run_leases SET expires_at=clock_timestamp()-interval '1 second'")
    assert.equal(await dispatch.settleExpired(owner, '1'), true)
    assert.deepEqual((await pool.query('SELECT execution_state,active_run_id FROM conversation_sessions WHERE id=1')).rows,
      [{ execution_state: 'idle', active_run_id: null }])
    assert.equal((await pool.query("SELECT state FROM agent_run_dispatch WHERE run_id='queued-run'")).rows[0].state, 'selected')
    if (prompt.kind === 'confirm') {
      await pool.query(`ALTER TABLE agent_run_checkpoints ADD COLUMN version bigint, ADD COLUMN sequence bigint,
          ADD COLUMN phase text, ADD COLUMN nonce bytea, ADD COLUMN payload bytea;
        CREATE TABLE agent_run_events(user_id uuid,session_id integer,run_id text,event_id text,sequence bigint,nonce bytea,payload bytea,created_at timestamptz);`)
      const target = { ...identity, runId: 'queued-run' }
      const codec = createAgentRunCodec('synthetic-key')
      const encrypted = codec.encryptCheckpoint({ identity: target, status: 'waiting', phase: 'idle',
        round: 1, version: 0, sequence: 0, context: null, displayTimeline: [] } as unknown as RunCheckpoint<unknown>)
      await pool.query(`INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,status,version,sequence,phase,nonce,payload)
        VALUES ($1,1,'queued-run','waiting',0,0,'idle',$2,$3)`, [owner, encrypted.nonce, encrypted.payload])
      await pool.query("UPDATE conversation_sessions SET active_run_id='queued-run',execution_state='running'")
      await pool.query("UPDATE agent_interaction_resumes SET run_id='queued-run',completed_at=NULL,created_at=clock_timestamp()-interval '3 minutes'")
      await pool.query("UPDATE agent_run_dispatch SET blocked_reason='version_conflict' WHERE run_id='queued-run'")
      await pool.query("INSERT INTO agent_run_leases VALUES ($1,1,'queued-run',clock_timestamp()+interval '1 minute')", [owner])
      assert.equal(await dispatch.settleExpired(owner, '1'), false)
      await pool.query('DELETE FROM agent_run_leases')
      assert.deepEqual(await dispatch.listReady(), [{ ownerId: owner, sessionId: '1' }])
      assert.equal(await dispatch.settleExpired(owner, '1'), true)
      assert.equal(await dispatch.settleExpired(owner, '1'), false)
      const { rows: [event] } = await pool.query('SELECT event_id,sequence,nonce,payload FROM agent_run_events')
      assert.equal(codec.decryptEvent(target, event.event_id, Number(event.sequence), event.nonce, event.payload).payload.status, 'unknown')
      assert.equal((await pool.query('SELECT active_run_id FROM conversation_sessions')).rows[0].active_run_id, null)
    }
  } finally { await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
})

test('跨会话读取通过 PostgreSQL 真实阶段和 owner 校验', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `session_tools_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer, user_id uuid, active_run_id text, title text, source text, summary text, updated_at timestamptz);
      CREATE TABLE conversation_messages(id integer, session_id integer, conversation_seq integer, role text, content text, content_json jsonb, created_at timestamptz, sent_at timestamptz, canonical_batch_id text);
      CREATE TABLE agent_run_dispatch(user_id uuid,session_id integer,run_id text,state text);
      CREATE TABLE agent_run_checkpoints(user_id uuid,session_id integer,run_id text,status text,updated_at timestamptz);
      ${interactionTables}`)
    const ownerId = randomUUID()
    await pool.query("INSERT INTO conversation_sessions VALUES (1,$1,'synthetic','本人','web',NULL,now()),(2,$2,NULL,'他人','web',NULL,now()),(3,$1,NULL,'子会话','subagent',NULL,now())", [ownerId, randomUUID()])
    await pool.query("INSERT INTO interaction_prompts (id,user_id,session_id,status,expires_at) VALUES (1,$1,1,'active',now()+interval '1 hour')", [ownerId])
    await pool.query("INSERT INTO agent_interaction_bindings VALUES ($1,1,'synthetic',1)", [ownerId])
    await pool.query("INSERT INTO conversation_messages VALUES (1,1,1,'user','其他正文',NULL,now(),NULL,NULL),(2,1,2,'user','目标正文',NULL,now(),NULL,NULL)")
    const reader = createPostgresAgentConversationSessionsReader(pool, createPostgresAgentExecutionPhaseReader(pool))
    const identity = { ownerId, sessionId: '1', runId: 'synthetic' }
    const signal = new AbortController().signal
    assert.deepEqual((await reader.list(identity, { status: 'waiting_confirmation', limit: 10 }, signal)).map(item => item.session_id), [1])
    assert.equal(await reader.read(identity, { session_id: 2, limit: 1 }, signal), null)
    const result = await reader.read(identity, { session_id: 1, query: '目标', limit: 1 }, signal)
    assert.equal(result?.execution_phase, 'waiting_confirmation')
    assert.equal(result?.has_more, false)
    assert.equal(result?.messages[0]?.message_id, 2)
    await pool.query("UPDATE interaction_prompts SET expires_at=now()-interval '1 minute'")
    assert.equal((await reader.list(identity, { status: 'running', limit: 10 }, signal))[0]?.session_id, 1)
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})

test('跨会话发送原子投递，不设确认门，重放保持一条消息', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const schema = `session_send_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) })
  try {
    await pool.query(`CREATE TABLE conversation_sessions(id integer,user_id uuid,title text,source text,last_message_seq bigint,updated_at timestamptz,execution_state text,pending_message_count integer);
      CREATE TABLE conversation_messages(id serial,session_id integer,conversation_seq bigint,role text,content text,content_json jsonb,run_id text,created_at timestamptz,sent_at timestamptz);
      CREATE TABLE agent_run_startups(user_id uuid,session_id integer,run_id text,status text,created_at timestamptz,updated_at timestamptz);
      CREATE TABLE agent_run_dispatch(user_id uuid,session_id integer,run_id text,state text,nonce bytea,payload bytea,request_expires_at timestamptz,message_id integer,UNIQUE(user_id,session_id,run_id));
      CREATE TABLE conversation_session_send_receipts(session_id integer,run_id text,round_id text,tool_call_id text,target_session_id integer,message_id integer,target_run_id text,dispatch text,PRIMARY KEY(session_id,run_id,round_id,tool_call_id))`)
    for (const migration of conversationMessageOrigin.build(db)) await db.executeQuery(migration.compile())
    const ownerId = randomUUID(), sender = { ownerId, sessionId: '1', runId: 'synthetic', roundId: 'round' }
    await pool.query("INSERT INTO conversation_sessions VALUES (1,$1,'来源','web',0,now(),'running',0),(2,$1,'目标','web',0,now(),'idle',0)", [ownerId])
    let notifications = 0
    const delivery = createPostgresSessionDelivery({
      db, pool, dispatchSecret: 'synthetic', dispatchTtlSeconds: 3600,
      pin: async () => ({ accessVersion: 'a'.repeat(64), modelIdentity: 'gugu-model-v1.a.b', accessScopeHash: 'b'.repeat(64) }),
      async notify() {
        notifications++
        assert.equal((await pool.query('SELECT id FROM conversation_messages WHERE session_id=2')).rowCount, notifications)
      },
    })
    const input = { session_id: 2, message: '合成正文' }
    const signal = new AbortController().signal
    const request = (toolCallId: string) => ({ toolCallId })
    assert.match(JSON.stringify(await delivery.sessionSend.commit(sender, input, request('call'), signal)), /"dispatch":"started"/)
    assert.match(JSON.stringify(await delivery.sessionSend.commit(sender, input, request('call'), signal)), /"dispatch":"replayed"/)
    const { rows } = await pool.query('SELECT content_json,origin FROM conversation_messages WHERE session_id=2')
    assert.equal(rows.length, 1)
    assert.equal(rows[0]?.origin, 'agent')
    assert.equal(rows[0]?.content_json[0].from_session_id, 1)
    assert.deepEqual(rows[0]?.content_json[1], { type: 'text', text: input.message })
    const materialized = await materializeOwnedWebMessage({
      content: input.message, content_json: rows[0]?.content_json, files: null, references_json: null,
    }, async () => { throw new Error('咕咕消息不应读取附件') }, '1')
    const canonical = canonicalizeMessage(materialized.currentUser!.message)
    const projected = JSON.stringify(renderCanonicalEvents([canonical]))
    assert.match(projected, /来自会话 #1「来源」/)
    assert.match(projected, /<<<GUGU_AGENT_MESSAGE_BEGIN>>>.*合成正文.*<<<GUGU_AGENT_MESSAGE_END>>>/)
    assert.equal(notifications, 1)
    assert.match(JSON.stringify(await delivery.sessionSend.commit(sender, input, request('second'), signal)), /"dispatch":"replayed"/)
    assert.equal(notifications, 1)
    await pool.query("UPDATE conversation_messages SET created_at=now()-interval '11 minutes'")
    assert.match(JSON.stringify(await delivery.sessionSend.commit(sender, input, request('third'), signal)), /"dispatch":"queued"/)
    assert.equal((await pool.query('SELECT id FROM conversation_messages WHERE session_id=2')).rowCount, 2)
    assert.equal(notifications, 2)
  } finally {
    await db.destroy()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
