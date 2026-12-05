import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import type { Database } from '@gugu/core/data'
import { stableJson } from '@gugu/core/agent'
import type { ConfirmedMemoryTurn, MemoryTurn } from './history.js'

type Backend = 'sqlite' | 'postgres'
type Materialized = { sessionId: number; head: number; cursor: string; streamId: string; turnId: string; runId: string }
type LocalTurn = MemoryTurn & { native: Materialized }

function stableId(value: string) {
  const hex = createHash('sha256').update(value).digest('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), '5' + hex.slice(13, 16), '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-')
}

export async function installNativeMemoryHistory(db: Kysely<Database>, backend: Backend) {
  const table = backend === 'postgres' ? 'gugu_sync.memory_history_native' : 'desktop_memory_history_native'
  const queue = backend === 'postgres' ? 'gugu_sync.memory_history_queue' : 'desktop_memory_history_queue'
  await sql`CREATE TABLE IF NOT EXISTS ${sql.table(table)} (
    owner text NOT NULL, stream_id text NOT NULL, session_id integer NOT NULL, turn_id text NOT NULL,
    run_id text NOT NULL, head integer NOT NULL, sequence integer NOT NULL,
    PRIMARY KEY(owner,stream_id,turn_id), UNIQUE(owner,session_id,run_id),
    UNIQUE(owner,stream_id,sequence)
  )`.execute(db)
  await sql`CREATE INDEX IF NOT EXISTS memory_native_owner_session_idx ON ${sql.table(table)}(owner,session_id)`.execute(db)
  await sql`CREATE TABLE IF NOT EXISTS ${sql.table(queue)} (
    owner text NOT NULL, session_id integer NOT NULL, run_id text NOT NULL,
    PRIMARY KEY(owner,session_id,run_id)
  )`.execute(db)
}

export function createNativeMemoryHistory(db: Kysely<Database>, backend: Backend, rawOwner: string, namespace: string) {
  const postgres = backend === 'postgres'
  const owner = postgres ? rawOwner : rawOwner.replaceAll('-', '')
  const table = sql.table(postgres ? 'gugu_sync.memory_history_native' : 'desktop_memory_history_native')
  const queue = sql.table(postgres ? 'gugu_sync.memory_history_queue' : 'desktop_memory_history_queue')
  const lock = postgres ? sql`FOR NO KEY UPDATE` : sql``
  const truth = postgres ? sql`false` : sql`0`
  const time = (timestamp: string) => postgres ? sql`CAST(${timestamp} AS timestamptz)` : sql`${timestamp}`
  const json = (value: unknown) => value == null ? sql`NULL` : postgres
    ? sql`CAST(${JSON.stringify(value)} AS jsonb)` : sql`${JSON.stringify(value)}`
  const decode = (value: unknown): unknown => !postgres && typeof value === 'string' ? JSON.parse(value) : value

  async function next(cursor: string): Promise<LocalTurn | null> {
    if (!/^\d{1,18}$/u.test(cursor)) throw new TypeError('本机会话同步游标无效')
    const { rows: [batch] } = await sql<{
      cursor: string; sessionId: number; runId: string; title: string; committedAt: Date | string; streamId: string | null
    }>`
      SELECT CAST(b.id AS text) AS cursor,s.id AS "sessionId",b.run_id AS "runId",s.title,b.created_at AS "committedAt",
        (SELECT n.stream_id FROM ${table} n WHERE n.owner=${owner} AND n.session_id=s.id LIMIT 1) AS "streamId"
      FROM conversation_batches b JOIN conversation_sessions s ON s.id=b.session_id
      WHERE b.id>CAST(${cursor} AS bigint) AND b.version='finalize-v1' AND s.user_id=${owner}
        AND (s.source IS NULL OR s.source='web') AND s.chat_id IS NULL AND s.bot_id IS NULL
        AND EXISTS (SELECT 1 FROM conversation_messages m WHERE m.session_id=s.id AND m.run_id=b.run_id AND m.role='user')
        AND EXISTS (SELECT 1 FROM conversation_messages m WHERE m.session_id=s.id AND m.run_id=b.run_id AND m.role='assistant' AND m.canonical_batch_id IS NULL)
      ORDER BY b.id LIMIT 1`.execute(db)
    if (!batch) return null
    const { rows } = await sql<{
      role: MemoryTurn['messages'][number]['role']; content: string; contentJson: unknown;
      displayTimeline: unknown; sequence: string | number; display: boolean | number
    }>`
      SELECT role,content,content_json AS "contentJson",display_timeline AS "displayTimeline",conversation_seq AS sequence,
        (role='assistant' AND canonical_batch_id IS NULL) AS display
      FROM conversation_messages WHERE session_id=${batch.sessionId} AND run_id=${batch.runId}
        AND role IN ('user','assistant','tool') ORDER BY
        CASE WHEN role='user' THEN 0 WHEN role='assistant' AND canonical_batch_id IS NULL THEN 2 ELSE 1 END,conversation_seq`.execute(db)
    if (!rows.length) return null
    const streamId = batch.streamId ?? stableId(JSON.stringify([namespace, batch.sessionId]))
    const turnId = stableId(JSON.stringify([streamId, batch.runId]))
    const messages = rows.map(row => ({
      role: row.role, content: row.content, contentJson: decode(row.contentJson),
      displayTimeline: decode(row.displayTimeline), display: Boolean(row.display),
    }))
    return { streamId, turnId, title: batch.title, committedAt: new Date(batch.committedAt).toISOString(), messages,
      native: { sessionId: batch.sessionId, runId: batch.runId, head: Number(rows.at(-1)!.sequence), cursor: batch.cursor, streamId, turnId } }
  }

  async function mapTurn(tx: Transaction<Database>, turn: Omit<Materialized, 'cursor'>, sequence: number) {
    await sql`INSERT INTO ${table}(owner,stream_id,session_id,turn_id,run_id,head,sequence)
      VALUES(${owner},${turn.streamId},${turn.sessionId},${turn.turnId},${turn.runId},${turn.head},${sequence})
      ON CONFLICT(owner,stream_id,turn_id) DO NOTHING`.execute(tx)
  }

  async function confirm(native: Materialized, sequence: number) {
    await db.transaction().execute(async tx => {
      await mapTurn(tx, native, sequence)
      await sql`INSERT INTO ${queue}(owner,session_id,run_id)
        SELECT n.owner,n.session_id,n.run_id FROM ${table} n
        JOIN conversation_sessions s ON s.id=n.session_id AND s.user_id=${owner}
        WHERE n.owner=${owner} AND n.stream_id=${native.streamId} AND n.turn_id=${native.turnId}
          AND n.head<=s.baseline_message_seq
        ON CONFLICT(owner,session_id,run_id) DO NOTHING`.execute(tx)
    })
  }

  async function apply(turn: ConfirmedMemoryTurn) {
    return db.transaction().execute(async tx => {
      if (postgres) await sql`SELECT pg_advisory_xact_lock(hashtextextended(${'memory-native:' + owner},0))`.execute(tx)
      const { rows: [mapped] } = await sql<{ session_id: number; turn_id: string }>`
        SELECT session_id,turn_id FROM ${table} WHERE owner=${owner} AND stream_id=${turn.streamId}
        ORDER BY (turn_id=${turn.turnId}) DESC,sequence DESC LIMIT 1`.execute(tx)
      if (mapped?.turn_id === turn.turnId) return true
      const at = time(turn.committedAt)
      let sessionId = mapped?.session_id
      if (!sessionId) {
        const { rows: [session] } = await sql<{ id: number }>`INSERT INTO conversation_sessions
          (user_id,title,title_locked,summary,source,context_epoch,created_at,updated_at)
          VALUES(${owner},${turn.title},${truth},'','web',1,${at},${at}) RETURNING id`.execute(tx)
        if (!session) throw new Error('同步会话创建失败')
        sessionId = session.id
      }
      const { rows: [session] } = await sql<{ last: number | string; active: string | null }>`
        SELECT last_message_seq AS last,active_run_id AS active FROM conversation_sessions
        WHERE id=${sessionId} AND user_id=${owner} AND (source IS NULL OR source='web') ${lock}`.execute(tx)
      if (!session || session.active) return false
      const runId = 'synced:' + turn.turnId
      const { rows: [batch] } = await sql<{ id: number | string }>`INSERT INTO conversation_batches
        (session_id,version,run_id,round_id,digest,created_at)
        VALUES(${sessionId},'sync-v1',${runId},'round-1',${turn.turnId},${at}) RETURNING id`.execute(tx)
      if (!batch) throw new Error('同步会话批次写入失败')
      let head = Number(session.last)
      for (const message of turn.messages) {
        const id = message.role !== 'user' && !message.display ? batch.id : null
        await sql`INSERT INTO conversation_messages
          (session_id,conversation_seq,role,content,content_json,display_timeline,canonical_batch_id,run_id,round_id,created_at,sent_at)
          VALUES(${sessionId},${++head},${message.role},${message.content},${json(message.contentJson)},${json(message.displayTimeline)},
            ${id},${runId},'round-1',${at},${at})`.execute(tx)
      }
      await sql`UPDATE conversation_sessions SET last_message_seq=${head},updated_at=${at}
        WHERE id=${sessionId} AND user_id=${owner}`.execute(tx)
      await mapTurn(tx, { sessionId, streamId: turn.streamId, turnId: turn.turnId, runId, head }, turn.sequence)
      return true
    })
  }

  async function applySummary(change: { streamId: string; through: number; delta: { summary: string } }) {
    return db.transaction().execute(async tx => {
      const { rows: [head] } = await sql<{ session_id: number; head: number }>`
        SELECT session_id,head FROM ${table} WHERE owner=${owner} AND stream_id=${change.streamId}
          AND sequence=${change.through}`.execute(tx)
      if (!head) return false
      const { rows: [session] } = await sql<{ baseline: number | string; baselineHash: string | null; last: number | string; active: string | null }>`
        SELECT baseline_message_seq AS baseline,baseline_message_hash AS "baselineHash",last_message_seq AS last,active_run_id AS active FROM conversation_sessions
        WHERE id=${head.session_id} AND user_id=${owner} ${lock}`.execute(tx)
      if (!session || session.active) return false
      const { rows: [span] } = await sql<{ count: number | string; end: number | string }>`
        SELECT COUNT(*) AS count,MAX(head) AS end FROM ${table} WHERE owner=${owner}
          AND session_id=${head.session_id} AND stream_id=${change.streamId} AND sequence<=${change.through}`.execute(tx)
      if (!span || Number(span.count) !== change.through) return false
      const end = Number(span.end)
      const baseline = Number(session.baseline)
      if (baseline > end) return true
      if (baseline === end && (await sql`SELECT 1 FROM conversation_messages
        WHERE session_id=${head.session_id} AND role='summary' AND covers_until_seq=${end}
          AND content=${change.delta.summary} LIMIT 1`.execute(tx)).rows.length) return true
      const { rows } = await sql<{ id: number; role: string; content: string; contentJson: unknown; runId: string; shared: number | null }>`
        SELECT m.id,m.role,m.content,m.content_json AS "contentJson",m.run_id AS "runId",n.sequence AS shared
        FROM conversation_messages m LEFT JOIN ${table} n ON n.owner=${owner} AND n.session_id=m.session_id AND n.run_id=m.run_id
        WHERE m.session_id=${head.session_id} AND m.role<>'summary'
          AND coalesce(m.history_anchor_seq,m.conversation_seq)<=${end}
          AND coalesce(m.history_anchor_seq,m.conversation_seq)>${baseline}
        ORDER BY coalesce(m.history_anchor_seq,m.conversation_seq),m.conversation_seq`.execute(tx)
      if (rows.some(row => row.shared === null || row.shared > change.through)) return false
      const hash = baseline === end && session.baselineHash ? session.baselineHash : createHash('sha256').update(stableJson(rows.map(row => ({
        id: row.id, role: row.role, content: decode(row.contentJson) ?? row.content,
      })))).digest('hex')
      const sequence = Number(session.last) + 1, at = time(new Date().toISOString())
      await sql`DELETE FROM conversation_messages WHERE session_id=${head.session_id} AND role='summary'`.execute(tx)
      await sql`INSERT INTO conversation_messages(session_id,conversation_seq,role,content,covers_until_seq,created_at)
        VALUES(${head.session_id},${sequence},'summary',${change.delta.summary},${end},${at})`.execute(tx)
      await sql`UPDATE conversation_sessions SET last_message_seq=${sequence},baseline_message_seq=${end},
        baseline_message_hash=${hash},context_epoch=context_epoch+1,snapshot_hash=NULL,session_info_hash=NULL,
        snapshot_expires_at=NULL WHERE id=${head.session_id} AND user_id=${owner}`.execute(tx)
      return true
    })
  }

  async function queueCompaction(sessionId: number, runId: string) {
    await sql`INSERT INTO ${queue}(owner,session_id,run_id) VALUES(${owner},${sessionId},${runId})
      ON CONFLICT(owner,session_id,run_id) DO NOTHING`.execute(db)
  }

  async function pendingCompactions() {
    const { rows } = await sql<{ streamId: string; turnId: string }>`
      SELECT stream_id AS "streamId",turn_id AS "turnId" FROM (
        SELECT n.stream_id,n.turn_id,ROW_NUMBER() OVER(PARTITION BY n.stream_id ORDER BY n.sequence DESC) AS rank
        FROM ${queue} q JOIN ${table} n ON n.owner=q.owner AND n.session_id=q.session_id AND n.run_id=q.run_id
        WHERE q.owner=${owner}
      ) candidates WHERE rank=1 ORDER BY stream_id LIMIT 20`.execute(db)
    return rows
  }

  async function confirmCompaction(streamId: string, turnId: string) {
    await sql`DELETE FROM ${queue} WHERE owner=${owner} AND EXISTS (
      SELECT 1 FROM ${table} n JOIN ${table} boundary ON boundary.owner=n.owner AND boundary.stream_id=n.stream_id
      WHERE n.owner=${owner} AND n.stream_id=${streamId} AND boundary.turn_id=${turnId}
        AND n.sequence<=boundary.sequence AND n.session_id=${queue}.session_id AND n.run_id=${queue}.run_id)`.execute(db)
  }

  return { next, confirm, apply, applySummary, queueCompaction, pendingCompactions, confirmCompaction }
}
