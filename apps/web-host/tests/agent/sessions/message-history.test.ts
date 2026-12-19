import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import test from 'node:test'
import {
  createPostgresAgentInteractionHistory,
  projectAgentMessageBodies as projectMessageBodies,
  projectAgentMessageBodiesWithMentions as projectMessageBodiesWithMentions,
  projectAgentTimelineEvents as projectTimelineEvents,
} from '@gugu/core/agent-sessions'
import {
  AgentSessionNotFoundError,
  createAgentMessageHistory,
} from '../../../src/modules/agent/chat/read.js'

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('历史投影剥离工具内部输入输出与多媒体载荷', () => {
  const events = projectTimelineEvents([{
    id: 9,
    displayTimeline: [{
      kind: 'tool', toolInput: { secret: '不得回显' },
      toolResult: [{ type: 'video', source: { type: 'base64', data: 'synthetic-bytes' } }],
      timelineOrder: 9001, createdAt: '2026-11-12T00:00:00Z',
    }],
  }]) as Array<Record<string, unknown>>
  assert.equal(events.length, 1)
  assert.equal('toolInput' in events[0]!, false)
  assert.equal('toolResult' in events[0]!, false)
  assert.deepEqual(events[0]!.detailSource, { kind: 'timeline', messageId: 9, index: 0 })
  assert.equal(events[0]!.detailsAvailable, true)
})

test('跨会话来源和发送回执只投影导航字段', () => {
  const [row] = projectMessageBodies([{
    id: 10, role: 'user', content: '转交资料', is_display_body: true, has_display_timeline: false,
    display_timeline: null, run_id: 'run', round_id: null, created_at: new Date(),
    agent_message: { type: 'agent-message', from_session_id: 1, from_session_title: '来源', from_message_id: 3, sent_at: null, private: '不应显示' },
  }])
  assert.deepEqual(row?.agentMessage, { from_session_id: 1, from_session_title: '来源', from_message_id: 3, sent_at: null })
  const [event] = projectTimelineEvents([{ id: 1, displayTimeline: [{ kind: 'tool', toolName: 'session_send',
    toolResult: { target_session_id: 2, message_id: 10, private: '不应显示' } }] }]) as Array<Record<string, unknown>>
  assert.deepEqual(event?.sessionSendReceipt, { target_session_id: 2, message_id: 10 })
  assert.equal(event?.toolResult, undefined)
})

test('消息正文只返回展示正文，时间线过大时保留正文并标记省略', () => {
  const base = {
    role: 'assistant', content: '已完成', files: null, run_id: 'run-x', round_id: 'round-x',
    created_at: new Date('2026-11-12T00:00:00Z'), conversation_seq: '1',
  }
  const rows = projectMessageBodies([
    { ...base, id: 1, is_display_body: true, has_display_timeline: false, display_timeline: null },
    { ...base, id: 2, is_display_body: true, has_display_timeline: true, display_timeline: [{ kind: 'assistant' }] },
    { ...base, id: 3, is_display_body: true, has_display_timeline: true, display_timeline: null },
    { ...base, id: 4, is_display_body: false, has_display_timeline: false, display_timeline: null },
  ])
  assert.deepEqual(rows.map(({ id }) => id), [1, 3])
  assert.equal(rows[1]?.timelineOmitted, true)
  assert.equal('contentJson' in rows[0]!, false)
  assert.equal('displayTimeline' in rows[0]!, false)
})

test('QQ 历史仅移除匹配同条附件的占位符并保留不匹配的用户文本', () => {
  const createdAt = new Date('2026-11-12T00:00:00Z')
  const row = {
    role: 'user', is_display_body: true, has_display_timeline: false,
    display_timeline: null, run_id: null, round_id: null, conversation_seq: '1', created_at: createdAt,
  }
  const marker = '<attachmentType="image/jpeg",attachmentIndex=0,description="opaque">'
  const projected = projectMessageBodies([
    { ...row, id: 1, content: marker, files: [{ mime: 'image/jpeg; charset=binary', quoted: false }] },
    { ...row, id: 2, content: marker, files: [{ mime: 'image/png', quoted: false }] },
    { ...row, id: 3, content: marker, files: [{ mime: 'image/jpeg', quoted: true }] },
  ], 'qq')
  assert.deepEqual(projected.map(({ content }) => content), ['', marker, marker])
  assert.equal(projectMessageBodies([
    { ...row, id: 4, content: marker, files: [{ mime: 'image/jpeg', quoted: false }] },
  ], 'web')[0]?.content, marker)
})

test('群聊历史正文和引用原文按已解析昵称展示，未知平台 ID 保持原样', () => {
  const [message] = projectMessageBodiesWithMentions([{
    id: 20, role: 'user', content: '<@member-1> <@unknown>', files: null,
    created_at: new Date('2026-11-12T00:00:00Z'), is_display_body: true,
    has_display_timeline: false, display_timeline: null,
    run_id: null, round_id: null, quoted_text: '<@!other-bot> 你好',
  }], 'qq', new Map([['member-1', '小北'], ['other-bot', '二号小咕']]))

  assert.equal(message?.content, '@小北 <@unknown>')
  assert.equal(message?.quotedText, '@二号小咕 你好')
})

test('历史正文保留聊天恢复字段并按优先级生成发生时间', () => {
  const bodyMarker = '<attachmentType="image/jpeg",attachmentIndex=0,description="opaque">'
  const quoteMarker = '<attachmentType="image/png",attachmentIndex=1,description="quoted">'
  const files = [
    { mime: 'image/jpeg', quoted: false },
    { mime: 'image/png', quoted: true },
  ]
  const createdAt = new Date('2026-11-12T00:00:00Z')
  const platformSentAt = 1_800_000_000_000
  const eventReceivedAt = 1_700_000_000_000
  const [message] = projectMessageBodies([{
    id: 7, role: 'user', content: bodyMarker, files, created_at: createdAt,
    is_display_body: true, has_display_timeline: false, display_timeline: null,
     run_id: 'run-4', round_id: 'round-2',
    client_message_id: 'client-7', quoted_text: quoteMarker,
    references_json: [{ type: 'project', id: 9 }],
    platform_user_id: 'member-2', platform_user_name: '小北', platform_bot_user_id: 'bot-1',
    run_outcome: { status: 'interrupted' },
    im_platform_sent_ms: platformSentAt, im_event_received_ms: eventReceivedAt,
  }], 'qq')

  assert.equal(message?.content, '')
  assert.equal(message?.quotedText, '')
  assert.equal(message?.clientMessageId, 'client-7')
  assert.equal(message?.timelineOrder, 7_000_000)
  assert.deepEqual(message?.files, files)
  assert.deepEqual(message?.references, [{ type: 'project', id: 9 }])
  assert.equal(message?.platformUserId, 'member-2')
  assert.equal(message?.platformUserName, '小北')
  assert.equal(message?.platformBotUserId, 'bot-1')
  assert.deepEqual(message?.runOutcome, { status: 'interrupted' })
  assert.equal(message?.createdAt, createdAt.toISOString())
  assert.equal(message?.occurredAt, new Date(platformSentAt).toISOString())

  const receivedOnly = projectMessageBodies([{
    id: 8, role: 'user', content: 'received', files: null, created_at: createdAt,
    is_display_body: true, has_display_timeline: false, display_timeline: null,
     run_id: null, round_id: null,
    im_platform_sent_ms: null, im_event_received_ms: eventReceivedAt,
  }])[0]
  assert.equal(receivedOnly?.occurredAt, new Date(eventReceivedAt).toISOString())
})

test('消息历史按会话来源应用 QQ 附件占位符投影', async () => {
  const marker = '<attachmentType="image/jpeg",attachmentIndex=0,description="opaque">'
  const pool = {
    async query(sql: string) {
      if (sql.includes('FROM conversation_sessions'))
        return { rows: [{ id: 3, source: 'qq' }], rowCount: 1 }
      if (sql.includes('pg_column_size')) return {
        rows: [{
          id: 9, role: 'user', content: marker, is_display_body: true,
          display_timeline: null, has_display_timeline: false,
          files: [{ mime: 'image/jpeg', quoted: false }], conversation_seq: '1',
          run_id: null, round_id: null, created_at: new Date('2026-11-12T00:00:00Z'),
        }],
        rowCount: 1,
      }
      if (sql.includes('SELECT 1 FROM conversation_messages')) return { rows: [], rowCount: 0 }
      if (sql.includes('FROM conversation_messages')) return { rows: [{ time_key: '1794441600000' }], rowCount: 1 }
      return { rows: [], rowCount: 0 }
    },
  }
  const page = await createAgentMessageHistory(pool as never).list('owner', 3, {})
  assert.equal(page.messages[0]?.content, '')
})

test('through_id 缺少同会话游标时生成空页，不回退为按 ID 截断', async () => {
  const statements: string[] = []
  let interactionReads = 0
  const pool = {
    async query(sql: string) {
      statements.push(sql)
      if (sql.includes('FROM conversation_sessions')) return { rows: [{ id: 3 }], rowCount: 1 }
      if (sql.includes('SELECT COALESCE')) return { rows: [], rowCount: 0 }
      if (sql.includes('pg_column_size')) return { rows: [], rowCount: 0 }
      return { rows: [], rowCount: 0 }
    },
  }
  const page = await createAgentMessageHistory(pool as never, {
    async listInteractions() { interactionReads++; return [] },
  }).list('owner', 3, { throughId: 999 })
  assert.deepEqual(page.messages, [])
  assert.deepEqual(page.interactions, [])
  assert.equal(interactionReads, 0)
  assert.equal(statements.some((sql) => /WHERE[\s\S]*AND FALSE/.test(sql)), true)
  const pageSql = statements.find((sql) => sql.includes('pg_column_size'))!
  assert.match(pageSql, /pg_column_size\(message\.display_timeline\) > 1048576/)
  assert.doesNotMatch(pageSql, /SELECT[\s\S]*message\.content_json,/)
})

test('消息历史按可见行分页、旧到新返回，并排除摘要与纯 canonical 工具行', {
  skip: !databaseUrl && '需要隔离 PostgreSQL：设置 GUGU_WEBUI_TEST_DATABASE_URL',
}, async () => {
  const schema = `gugu_agent_history_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 2 })
  try {
    await pool.query(`
      CREATE TABLE users (id uuid PRIMARY KEY);
      CREATE TABLE conversation_sessions (
        id serial PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), source text,
        title text, title_locked boolean, chat_type text, workspace_id integer, session_context jsonb,
        execution_state text, pending_message_count integer, bot_id text
      );
      CREATE TABLE workspaces (id serial PRIMARY KEY, name text, user_id uuid NOT NULL, enabled boolean NOT NULL DEFAULT true);
      CREATE TABLE conversation_pending_queues (user_id uuid, queue_id text, items jsonb);
      CREATE TABLE interaction_prompts (id integer PRIMARY KEY,user_id uuid,session_id integer,kind text,title text,body text,schema_json jsonb,status text,expires_at timestamptz,created_at timestamptz);
      CREATE TABLE interaction_actions (id integer PRIMARY KEY,prompt_id integer,token_hash text,option_id text,status text,expires_at timestamptz);
      CREATE TABLE conversation_messages (
        id serial PRIMARY KEY, session_id integer NOT NULL REFERENCES conversation_sessions(id),
        role text NOT NULL, content text NOT NULL, content_json jsonb, display_timeline jsonb,
        client_message_id text, quoted_text text, references_json jsonb,
        platform_user_id text, platform_user_name text, platform_bot_user_id text, run_outcome jsonb,
        files jsonb, conversation_seq bigint NOT NULL, run_id text, round_id text,
        im_platform_sent_ms bigint, im_event_received_ms bigint, created_at timestamptz NOT NULL
      );
    `)
    const owner = randomUUID(), other = randomUUID()
    await pool.query('INSERT INTO users (id) VALUES ($1), ($2)', [owner, other])
    const { rows: [session] } = await pool.query<{ id: number }>(
      'INSERT INTO conversation_sessions (user_id) VALUES ($1) RETURNING id', [owner],
    )
    const { rows: [foreign] } = await pool.query<{ id: number }>(
      'INSERT INTO conversation_sessions (user_id) VALUES ($1) RETURNING id', [other],
    )
    const workspaces = await pool.query<{ id: number }>(
      "INSERT INTO workspaces(name,user_id) VALUES ('本人的工作区',$1),('他人的工作区',$2) RETURNING id", [owner, other],
    )
    await pool.query('UPDATE conversation_sessions SET workspace_id=$1 WHERE id=$2', [workspaces.rows[1]!.id, session.id])
    const securedHistory = createAgentMessageHistory(pool, { workspaceShellSupported: () => true })
    assert.equal((await securedHistory.list(owner, session.id, {})).session.workspaceName, null)
    await pool.query('UPDATE conversation_sessions SET workspace_id=$1 WHERE id=$2', [workspaces.rows[0]!.id, session.id])
    assert.equal((await securedHistory.list(owner, session.id, {})).session.workspaceName, '本人的工作区')
    const created = new Date('2026-11-12T00:00:00Z')
    for (let index = 0; index < 4; index++) {
      await pool.query(
        `INSERT INTO conversation_messages (session_id,role,content,conversation_seq,created_at)
         VALUES ($1,$2,$3,$4,$5)`,
        [session.id, index % 2 === 0 ? 'user' : 'assistant', `m${index}`, index + 1, new Date(created.getTime() + index * 1000)],
      )
    }
    await pool.query(
      `INSERT INTO conversation_messages (session_id,role,content,content_json,display_timeline,conversation_seq,created_at)
       VALUES ($1,'summary','摘要',NULL,NULL,5,$2),
              ($1,'assistant','工具中间行','[{"type":"tool_use"}]',NULL,6,$3),
              ($1,'assistant','不应作为正文','[{"type":"tool_use"}]','null',7,$4),
              ($1,'assistant','', '[{"type":"tool_use"}]',
               '[{"kind":"tool","toolInput":{"private":"secret"},"toolResult":[{"type":"video","source":{"type":"base64","data":"secret-bytes"}}],"timelineOrder":7001,"createdAt":"2026-11-12T00:00:07Z"}]',8,$5)`,
      [session.id, new Date(created.getTime() + 4000), new Date(created.getTime() + 5000), new Date(created.getTime() + 6000), new Date(created.getTime() + 1500)],
    )
    const history = createAgentMessageHistory(pool)
    const first = await history.list(owner, session.id, { limit: 2 })
    assert.deepEqual(first.messages.map(({ content }) => content), ['m2', 'm3'])
    assert.deepEqual(first.pagination, {
      limit: 2, hasMore: true, hasNewer: false,
      oldestId: first.messages[0]?.id, newestId: first.messages[1]?.id,
    })
    const older = await history.list(owner, session.id, { limit: 10, beforeId: 3 })
    assert.deepEqual(older.messages.map(({ content }) => content), ['m0', 'm1'])
    assert.equal(older.pagination.hasMore, false)
    assert.deepEqual(older.pagination.oldestId, older.messages[0]?.id)
    const all = await history.list(owner, session.id, { limit: 20 })
    assert.deepEqual(all.messages.map(({ content }) => content), ['m0', 'm1', 'm2', 'm3'])
    assert.equal(all.timelineEvents.length, 1)
    assert.equal('toolInput' in (all.timelineEvents[0] as object), false)
    assert.equal('toolResult' in (all.timelineEvents[0] as object), false)
    const startedAt = '2026-11-12T00:00:06Z'
    const runningHistory = createAgentMessageHistory(pool, {
      activeStatuses: async () => new Map([[session.id, true]]),
      async readActiveRun(requestOwner, requestSession) {
        assert.equal(requestOwner, owner)
        assert.equal(requestSession, session.id)
        return {
          status: 'running',
          anchorMessageId: String(first.messages[0]!.id),
          displayTimeline: [{
            kind: 'tool', toolName: 'use_skill', toolCallId: 'call-active', toolStatus: 'running',
            eventId: 'active-display', runId: 'run-active', roundId: 'run-active:1',
            sequence: 1, anchorMessageId: String(first.messages[0]!.id), timelineOrder: '3000001',
            createdAt: startedAt, updatedAt: startedAt, toolStartedAt: startedAt, toolDurationMs: 200,
            toolResult: '合成内部结果',
          }],
        }
      },
    })
    const restored = await runningHistory.list(owner, session.id, { restoreInteractions: true })
    const activeEvent = restored.timelineEvents.find(item => item.eventId === 'active-display')
    assert.equal(activeEvent?.toolStatus, 'running')
    assert.equal(activeEvent?.toolStartedAt, startedAt)
    assert.equal(activeEvent?.toolDurationMs, 200)
    assert.equal(activeEvent?.toolResult, undefined)
    assert.equal((await runningHistory.list(owner, session.id, { beforeId: 3, restoreInteractions: true }))
      .timelineEvents.some(item => item.eventId === 'active-display'), false)
    // 旧版 PostgreSQL 保留 json 列，读取和分页应与 jsonb 一致。
    await pool.query('ALTER TABLE conversation_messages ALTER COLUMN display_timeline TYPE json USING display_timeline::json')
    assert.deepEqual(await history.list(owner, session.id, { limit: 2 }), first)
    assert.deepEqual(await history.list(owner, session.id, { limit: 10, beforeId: 3 }), older)
    assert.deepEqual(await history.list(owner, session.id, { limit: 20 }), all)
    const negative = await pool.query<{ id: number }>(
      `INSERT INTO conversation_messages (session_id,role,content,conversation_seq,im_platform_sent_ms,created_at)
       VALUES ($1,'user','负时间',9,-1,$2) RETURNING id`, [session.id, created],
    )
    const windows: Array<{ endBeforeMs?: string }> = []
    const windowHistory = createAgentMessageHistory(pool, { async listInteractions(_owner, _session, window) { windows.push(window); return [] } })
    const negativePage = await windowHistory.list(owner, session.id, { throughId: negative.rows[0]!.id })
    assert.equal(negativePage.messages[0]?.content, '负时间')
    assert.equal(windows[0]?.endBeforeMs, '-0.999')
    for (const [sequence, timestamp, expected] of [
      [10, '1969-12-31T23:59:59.999999Z', '0.000'],
      [11, '1969-12-31T23:59:59.998500Z', '-1.499'],
    ] as const) {
      const cursor = await pool.query<{ id: number }>(
        "INSERT INTO conversation_messages (session_id,role,content,conversation_seq,created_at) VALUES ($1,'user','边界',$2,$3::timestamptz) RETURNING id",
        [session.id, sequence, timestamp],
      )
      await windowHistory.list(owner, session.id, { throughId: cursor.rows[0]!.id })
      assert.equal(windows.at(-1)?.endBeforeMs, expected)
    }
    await pool.query(`INSERT INTO interaction_prompts VALUES
      (21,$1,$2,'choice','边界内','','{}','resolved','1970-01-01','1969-12-31T23:59:59.998500Z'),
      (22,$1,$2,'choice','边界外','','{}','resolved','1970-01-01','1969-12-31T23:59:59.998501Z')`, [owner, session.id])
    const actual = createAgentMessageHistory(pool, { listInteractions: createPostgresAgentInteractionHistory(pool) })
    const cursorId = (await pool.query<{ id: number }>('SELECT id FROM conversation_messages WHERE session_id=$1 AND conversation_seq=11', [session.id])).rows[0]!.id
    const actualPage = await actual.list(owner, session.id, { throughId: cursorId })
    assert.deepEqual(actualPage.interactions.map((item: unknown) => (item as { id: number }).id), [21])
    const inserted = await pool.query<{ id: number }>(`INSERT INTO conversation_messages
      (session_id,role,content,content_json,conversation_seq,created_at)
      VALUES ($1,'user','接收资料','[{"type":"agent-message","from_session_id":99,"from_session_title":"来源","from_message_id":6},{"type":"text","text":"接收资料"}]',50,now()) RETURNING id`, [session.id])
    const forwarded = await history.list(owner, session.id, { limit: 1 })
    assert.equal(forwarded.messages[0]?.id, inserted.rows[0]?.id)
    assert.equal(forwarded.messages[0]?.agentMessage?.from_session_id, 99)
    const absentThroughCursor = await history.list(owner, session.id, { throughId: 9999 })
    assert.deepEqual(absentThroughCursor.messages, [])
    await assert.rejects(
      history.list(owner, foreign.id, {}),
      (error: unknown) => error instanceof AgentSessionNotFoundError && error.statusCode === 404,
    )
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
