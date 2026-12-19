import { describeSessionSendTarget, parseSessionSendInput } from '../../../src/agent/tools/conversations/sessions.js'
import { currentRunQuery } from '../../../src/agent/context/assemble.js'
import { Kysely, SqliteDialect } from 'kysely'
import SQLite from 'better-sqlite3'
import { expect, it } from 'vitest'
import { createSqlAgentConversationSessionsReader, projectSessionMessageContent } from '../../../src/agent/sessions/session-tools.js'

it('按 owner 与阶段过滤，并按可展示消息探测分页', async () => {
  const owner = '11111111-1111-4111-8111-111111111111'
  const identity = { ownerId: owner, sessionId: '1', runId: 'synthetic' }
  const signal = new AbortController().signal
  const sqlite = new SQLite(':memory:')
  const db = new Kysely({ dialect: new SqliteDialect({ database: sqlite }) })
  try {
    sqlite.exec(`
      CREATE TABLE conversation_sessions (id INTEGER, user_id TEXT, title TEXT, source TEXT, summary TEXT, updated_at TEXT);
      CREATE TABLE conversation_session_send_receipts (target_session_id INTEGER, target_run_id TEXT, session_id INTEGER);
      CREATE TABLE desktop_im_sessions (owner_id TEXT, session_id INTEGER);
      CREATE TABLE conversation_messages (id INTEGER, session_id INTEGER, conversation_seq INTEGER, role TEXT, content TEXT, content_json TEXT, created_at TEXT, sent_at TEXT, canonical_batch_id TEXT);
      INSERT INTO conversation_sessions VALUES
        (1, '${owner.replaceAll('-', '')}', '本人', NULL, NULL, '2026-01-01'),
        (2, '${owner.replaceAll('-', '')}', '较新', 'qq', NULL, '2026-01-02'),
        (3, 'another', '其他', 'web', NULL, '2026-01-03'),
        (4, '${owner.replaceAll('-', '')}', '子会话', 'subagent', NULL, '2026-01-04');
    `)
    const insert = sqlite.prepare("INSERT INTO conversation_messages VALUES (?, 1, ?, 'user', ?, NULL, '2026-01-01', NULL, NULL)")
    for (let i = 1; i <= 210; i++) insert.run(i, i, i === 1 ? '更早 命中' : i === 207 ? '普通' : i === 210 ? '最近 命中' : '')
    const reader = createSqlAgentConversationSessionsReader(db, 'sqlite', async () => new Map([[1, 'waiting_confirmation'], [2, 'running']]))
    sqlite.prepare("INSERT INTO conversation_sessions VALUES (5, ?, '桌面 IM', 'web', NULL, '2026-01-05')").run(owner.replaceAll('-', ''))
    sqlite.prepare('INSERT INTO desktop_im_sessions VALUES (?, 5)').run(owner.replaceAll('-', ''))
    sqlite.exec("ALTER TABLE conversation_sessions ADD COLUMN chat_type TEXT")
    await expect(reader.target?.(identity, 5, signal)).resolves.toMatchObject({ session_id: 5 })
    sqlite.exec("UPDATE conversation_sessions SET chat_type='group' WHERE id=5")
    await expect(reader.target?.(identity, 1, signal)).resolves.toMatchObject({ session_id: 1 })
    await expect(reader.rejectionReason?.(identity, 5)).resolves.toContain('群聊')
    await expect(reader.rejectionReason?.(identity, 3)).resolves.toBeNull()
    await expect(reader.target?.(identity, 999, signal)).resolves.toBeNull()
    // 转发深度不限制，也不禁止向唤醒本次运行的来源会话回发（PRD-AGENT-9 §1.3）。
    sqlite.exec("INSERT INTO conversation_session_send_receipts VALUES (5,'delivered',1)")
    await expect(reader.target?.({ ...identity, sessionId: '5', runId: 'delivered' }, 1, signal))
      .resolves.toMatchObject({ session_id: 1 })
    for (const id of [2, 3, 4, 5]) await expect(reader.target?.(identity, id, signal)).resolves.toBeNull()
    await expect(reader.list(identity, { status: 'waiting_confirmation', limit: 1 }, signal))
      .resolves.toMatchObject([{ session_id: 1, execution_phase: 'waiting_confirmation' }])
    await expect(reader.list(identity, { source: 'qq', limit: 10 }, signal)).resolves.toMatchObject([{ session_id: 2 }])
    await expect(reader.read(identity, { session_id: 3, limit: 1 }, signal)).resolves.toBeNull()
    await expect(reader.read(identity, { session_id: 1, limit: 2 }, signal))
      .resolves.toMatchObject({ execution_phase: 'waiting_confirmation', has_more: true, messages: [{ seq: 207 }, { seq: 210 }] })
    await expect(reader.read(identity, { session_id: 1, before_seq: 207, limit: 1 }, signal))
      .resolves.toMatchObject({ has_more: false, messages: [{ seq: 1 }] })
    await expect(reader.read(identity, { session_id: 1, after_seq: 1, limit: 1 }, signal))
      .resolves.toMatchObject({ has_more: true, messages: [{ seq: 207 }] })
    await expect(reader.read(identity, { session_id: 1, around_message_id: 207, limit: 1 }, signal))
      .resolves.toMatchObject({ has_more: true, messages: [{ seq: 207 }] })
    await expect(reader.read(identity, { session_id: 1, query: '最近', limit: 1 }, signal))
      .resolves.toMatchObject({ has_more: false, messages: [{ seq: 210 }] })
    await expect(reader.read(identity, { session_id: 1, query: '命中', limit: 1 }, signal))
      .resolves.toMatchObject({ has_more: true, messages: [{ seq: 210 }] })
  } finally { await db.destroy() }
})

it('带结构的用户正文不依赖来源字段，未知结构不作为历史正文返回', () => {
  const project = (content_json: unknown) => projectSessionMessageContent({ role: 'user', content: '', content_json })
  expect(project([{ type: 'text', text: '普通用户正文' }])).toMatchObject({ text: '普通用户正文', fromSessionId: null, forwardable: true })
  expect(project([{ type: 'agent-message', from_session_id: 2, sent_at: '2026-01-01' }, { type: 'text', text: '转交' }]))
    .toMatchObject({ text: '转交', fromSessionId: 2, sentAt: '2026-01-01', forwardable: true })
  expect(project([{ type: 'text', text: '正文' }, { type: 'unknown' }]).forwardable).toBe(false)
  expect(project('无效 JSON').forwardable).toBe(false)
})

it('当前轮检索区分咕咕转交资料与普通用户输入', () => {
  expect(currentRunQuery({ currentUser: { message: { role: 'user', content: [
    { type: 'agent-message', from_session_id: 2 }, { type: 'text', text: '检查项目' },
  ] } } })).toBe('另一会话转交的任务资料：检查项目')
  expect(currentRunQuery({ currentUser: { message: { role: 'user', content: '检查项目' } } })).toBe('检查项目')
})

it('桌面阶段按持久确认状态读取，过期后恢复运行态', async () => {
  const { createSqliteAgentExecutionPhaseReader } = await import('../../../src/agent/sessions/desktop.js')
  const { conversationMessageOrigin } = await import('../../../../database/src/migrations/0079_conversation_message_origin.js')
  const sqlite = new SQLite(':memory:')
  const db = new Kysely<import('../../../src/data/schema.js').Database>({ dialect: new SqliteDialect({ database: sqlite }) })
  try {
    sqlite.exec(`CREATE TABLE conversation_sessions(id integer,user_id text,active_run_id text);
      CREATE TABLE conversation_messages(id integer);
      CREATE TABLE agent_run_checkpoints(user_id text,session_id integer,run_id text,status text,updated_at_ms integer);
      CREATE TABLE agent_interaction_bindings(user_id text,session_id integer,run_id text,prompt_id integer);
      CREATE TABLE interaction_prompts(id integer,user_id text,session_id integer,status text,expires_at text);
      INSERT INTO conversation_sessions VALUES (1,'11111111111141118111111111111111','r');
      INSERT INTO agent_interaction_bindings VALUES ('11111111111141118111111111111111',1,'r',1);
      INSERT INTO interaction_prompts VALUES (1,'11111111111141118111111111111111',1,'active','2999-01-01');`)
    for (const migration of conversationMessageOrigin.build(db)) await db.executeQuery(migration.compile())
    expect(sqlite.pragma('table_info(conversation_messages)')).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'origin' })]))
    const read = createSqliteAgentExecutionPhaseReader(db)
    const owner = '11111111-1111-4111-8111-111111111111'
    expect((await read([1], owner)).get(1)).toBe('waiting_confirmation')
    expect((await read([1], '22222222-2222-4222-8222-222222222222')).size).toBe(0)
    sqlite.exec("UPDATE interaction_prompts SET expires_at='2000-01-01'")
    expect((await read([1], owner)).get(1)).toBe('running')
  } finally { await db.destroy() }
})


it('从原始发送入参重建确认摘要，字符串 ID 与数字 ID 的摘要一致', () => {
  const target = { session_id: 516, title: '合成接收方', source: null }
  const parsed = parseSessionSendInput({ session_id: '516', message: ' 合成正文 ' })
  expect(parsed).toMatchObject({ success: true, data: { session_id: 516, message: '合成正文' } })
  if (!parsed.success) throw new Error('字符串会话 ID 未通过校验')
  expect(describeSessionSendTarget(parsed.data, target)).toEqual(
    describeSessionSendTarget({ session_id: 516, message: '合成正文' }, target),
  )
  for (const session_id of ['', '0', '1e3', '0x204', '2147483648'])
    expect(parseSessionSendInput({ session_id, message: '合成正文' }).success).toBe(false)
})
