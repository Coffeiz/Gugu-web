import { sql, type Kysely } from 'kysely'
import { dataContext } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import { addUtcDaysToDateKey, dateKeyInTimeZone, startOfDateKeyInTimeZone } from '../shared/date-time.js'
import { createAgentRunCodec } from '../agent/run/codec.js'
import { loadSqliteAgentRunSecret } from '../agent/run/sqlite-secret.js'

export async function readDesktopAgentUsage(db: Kysely<Database>, databasePath: string, ownerId: string) {
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const today = dateKeyInTimeZone(new Date(), timezone)
  const start = addUtcDaysToDateKey(today, -29)
  const days = Array.from({ length: 30 }, (_, index) => addUtcDaysToDateKey(start, index))
  const byDay = new Map(days.map(day => [day, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }]))
  const sinceMs = startOfDateKeyInTimeZone(start, timezone).getTime()
  const { rows } = await sql<{ session_id: number; run_id: string; version: number;
    nonce: Uint8Array; payload: Uint8Array; updated_at_ms: number }>`
    SELECT c.session_id,c.run_id,c.version,c.nonce,c.payload,c.updated_at_ms
    FROM agent_run_checkpoints c
    WHERE c.user_id=${owner} AND c.updated_at_ms>=${sinceMs}
      AND NOT EXISTS (
        SELECT 1 FROM desktop_agent_run_models model
        WHERE model.user_id=c.user_id AND model.session_id=c.session_id AND model.run_id=c.run_id
          AND (model.model_id GLOB 'cloud_*' OR model.model_id GLOB 'host_*')
      )
  `.execute(db)
  if (rows.length) {
    const codec = createAgentRunCodec(await loadSqliteAgentRunSecret(db, databasePath))
    for (const row of rows) {
      const day = byDay.get(dateKeyInTimeZone(new Date(row.updated_at_ms), timezone))
      if (!day) continue
      const identity = { ownerId, sessionId: String(row.session_id), runId: row.run_id }
      const checkpoint = codec.decryptCheckpoint(identity, row.version, row.nonce, row.payload)
      const usage = checkpoint.totalUsage
      if (!usage || typeof usage !== 'object') continue
      for (const key of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
        const value = usage[key]
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) day[key] += value
      }
    }
  }
  const values = [...byDay.values()]
  return {
    labels: days.map(day => day.slice(5).replace('-', '/')),
    tokens_in: values.map(day => day.input),
    tokens_out: values.map(day => day.output),
    cache_read: values.map(day => day.cacheRead),
    cache_write: values.map(day => day.cacheWrite),
  }
}

/** 只判断已落库的最终事件是否包含实际模型用量。 */
export async function hasDesktopAgentRunUsage(
  db: Kysely<Database>, databasePath: string, ownerId: string, sessionId: unknown, runId: unknown,
) {
  if (typeof sessionId !== 'number' || !Number.isSafeInteger(sessionId) || sessionId < 1 ||
      typeof runId !== 'string' || !runId || runId.length > 128) return false
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  const { rows: [row] } = await sql<{ sequence: number; event_id: string; nonce: Uint8Array; payload: Uint8Array }>`
    SELECT e.sequence,e.event_id,e.nonce,e.payload
    FROM agent_run_checkpoints c JOIN agent_run_events e
      ON e.user_id=c.user_id AND e.session_id=c.session_id AND e.run_id=c.run_id AND e.sequence=c.sequence
    WHERE c.user_id=${owner} AND c.session_id=${sessionId} AND c.run_id=${runId}
      AND c.status IN ('completed','failed','cancelled','unknown')
  `.execute(db)
  if (!row) return false
  const codec = createAgentRunCodec(await loadSqliteAgentRunSecret(db, databasePath))
  const event = codec.decryptEvent({ ownerId, sessionId: String(sessionId), runId },
    row.event_id, row.sequence, row.nonce, row.payload)
  if (event.type !== 'final' || !event.payload.usage || typeof event.payload.usage !== 'object') return false
  const usage = event.payload.usage as Record<string, unknown>
  return ['input', 'output', 'cacheRead', 'cacheWrite'].some(key => {
    const value = usage[key]
    return typeof value === 'number' && Number.isFinite(value) && value > 0
  })
}
