import { sql, type Kysely } from 'kysely'
import type { Database } from '../../data/schema.js'
import type { RunEvent, RunIdentity } from '../models.js'
import type { createAgentRunCodec } from './codec.js'
import { compactToken, createAgentEventReplay, type TokenCursor } from './event-delta.js'
import type { sqliteAgentRunScope } from './sqlite-store.js'

interface EventRow { event_id: string; sequence: number; nonce: Buffer; payload: Buffer }
export function createSqliteAgentEvents(db: Kysely<Database>, codec: ReturnType<typeof createAgentRunCodec>,
  now: () => number, scope: typeof sqliteAgentRunScope) {
  const replay = createAgentEventReplay(1)

  function query(identity: RunIdentity, filter: ReturnType<typeof sql>, limit = sql``) {
    const { owner, session, run } = scope(identity)
    return sql<EventRow>`SELECT event_id,sequence,nonce,payload FROM agent_run_events
      WHERE user_id=${owner} AND session_id=${session} AND run_id=${run} AND ${filter}
      ORDER BY sequence ASC ${limit}`.execute(db)
      .then(result => result.rows)
  }

  async function* iterate(identity: RunIdentity, after: number | null) {
    const rows = after === null ? await query(identity, sql`acknowledged=0`)
      : await query(identity, sql`sequence > ${after}`, sql`LIMIT 256`)
    const decode = (row: EventRow) => codec.decryptEvent(identity, row.event_id, row.sequence, row.nonce, row.payload)
    yield* replay(identity, rows, decode,
      (base, previous) => query(identity, sql`sequence BETWEEN ${base} AND ${previous}`))
  }

  function iterateAfter(identity: RunIdentity, sequence: number) {
    if (!Number.isSafeInteger(sequence) || sequence < 0) throw new TypeError('Agent run 事件序号无效')
    return iterate(identity, sequence)
  }

  async function collect(events: AsyncIterable<RunEvent>) {
    const restored: RunEvent[] = []
    for await (const event of events) restored.push(event)
    return restored
  }

  return {
    async append(tx: Kysely<Database>, identity: RunIdentity, events: readonly RunEvent[], offset?: number, prior?: TokenCursor) {
      const { owner, session, run } = scope(identity)
      for (const original of events) {
        const { event, cursor } = compactToken(original, offset, prior)
        const { nonce, payload } = codec.encryptEvent(identity, event)
        await sql`INSERT INTO agent_run_events(user_id,session_id,run_id,event_id,sequence,nonce,payload,created_at_ms)
          VALUES(${owner},${session},${run},${event.id},${event.sequence},${nonce},${payload},${now()})`.execute(tx)
        prior = cursor
      }
      return prior
    },
    iterateAfter,
    readAfter: (identity: RunIdentity, sequence: number) => collect(iterateAfter(identity, sequence)),
    pending: (identity: RunIdentity) => collect(iterate(identity, null)),
  }
}
