import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { memoryDeviceAuthorized, memoryTransaction } from '#memory-transaction'
import { contentText, type Json } from '@gugu/core/agent'
import type { MemoryCompactionPayload } from '@gugu/sync/memory/compaction'

type MemoryMessage = { role: 'user' | 'assistant' | 'tool'; content: string; contentJson?: unknown; displayTimeline?: unknown; display?: boolean }
export type MemoryTurn = {
  streamId: string
  turnId: string
  title: string
  committedAt: string
  messages: MemoryMessage[]
}
export type ConfirmedMemoryTurn = MemoryTurn & { sequence: number; cursor: string }

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/iu
export const maxMemoryTurnBytes = 2_000_000

export function parseMemoryTurn(input: unknown): MemoryTurn | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const turn = input as Partial<MemoryTurn>
  if (typeof turn.streamId !== 'string' || !uuid.test(turn.streamId)
    || typeof turn.turnId !== 'string' || !uuid.test(turn.turnId)
    || typeof turn.title !== 'string' || turn.title.length > 1000 || turn.title.includes('\0')
    || typeof turn.committedAt !== 'string' || !Number.isFinite(Date.parse(turn.committedAt))
    || !Array.isArray(turn.messages) || !turn.messages.length || turn.messages.length > 500
    || turn.messages[0]?.role !== 'user' || turn.messages.at(-1)?.role !== 'assistant'
    || turn.messages.some(message => !message || !['user', 'assistant', 'tool'].includes(message.role)
      || typeof message.content !== 'string' || message.content.includes('\0'))
    || Buffer.byteLength(JSON.stringify(turn)) > maxMemoryTurnBytes) return null
  return { streamId: turn.streamId, turnId: turn.turnId, title: turn.title, committedAt: turn.committedAt,
    messages: turn.messages.map(({ role, content, contentJson, displayTimeline, display }) => ({
      role, content, ...(contentJson === undefined ? {} : { contentJson }),
      ...(displayTimeline === undefined ? {} : { displayTimeline }),
      ...(display === true ? { display } : {}),
    })) }
}

export async function installMemoryHistory(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_history_streams (
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      id uuid NOT NULL,
      head integer NOT NULL DEFAULT 0,
      PRIMARY KEY(owner_id,id)
    );
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_history_turns (
      cursor bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      owner_id uuid NOT NULL,
      stream_id uuid NOT NULL,
      turn_id uuid NOT NULL,
      sequence integer NOT NULL,
      payload jsonb NOT NULL,
      fingerprint text NOT NULL,
      FOREIGN KEY(owner_id,stream_id) REFERENCES gugu_sync.memory_history_streams(owner_id,id) ON DELETE CASCADE,
      UNIQUE(owner_id,stream_id,turn_id),
      UNIQUE(owner_id,stream_id,sequence)
    );
    CREATE INDEX IF NOT EXISTS memory_history_turns_owner_cursor ON gugu_sync.memory_history_turns(owner_id,cursor);
  `)
}

export function createMemoryHistoryStore(pool: Pool) {
  async function append(owner: string, input: unknown, device?: string) {
    const turn = parseMemoryTurn(input)
    if (!turn) return null
    const fingerprint = createHash('sha256').update(JSON.stringify([turn.streamId, turn.turnId, turn.committedAt, turn.messages])).digest('hex')
    return memoryTransaction(pool, owner, async db => {
      if (device !== undefined && !await memoryDeviceAuthorized(db, owner, device)) return null
      const { rows: [existing] } = await db.query<{ cursor: string; sequence: number; fingerprint: string }>(`
        SELECT cursor::text,sequence,fingerprint FROM gugu_sync.memory_history_turns
        WHERE owner_id=$1 AND stream_id=$2 AND turn_id=$3`, [owner, turn.streamId, turn.turnId])
      if (existing) return existing.fingerprint === fingerprint ? { cursor: existing.cursor, sequence: existing.sequence } : null
      const { rows: [stream] } = await db.query<{ head: number }>(`
        INSERT INTO gugu_sync.memory_history_streams(owner_id,id,head) VALUES($1,$2,1)
        ON CONFLICT(owner_id,id) DO UPDATE SET head=memory_history_streams.head+1 RETURNING head`, [owner, turn.streamId])
      if (!stream) throw new Error('会话同步水位写入失败')
      const { rows: [result] } = await db.query<{ cursor: string; sequence: number }>(`
        INSERT INTO gugu_sync.memory_history_turns(owner_id,stream_id,turn_id,sequence,payload,fingerprint)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING cursor::text,sequence`,
      [owner, turn.streamId, turn.turnId, stream.head, JSON.stringify(turn), fingerprint])
      await db.query('SELECT pg_notify($1,$2)', ['gugu_webhost_sync', owner + ':memory'])
      if (!result) throw new Error('会话同步增量写入失败')
      return result
    })
  }

  async function pull(owner: string, cursor: string): Promise<ConfirmedMemoryTurn[]> {
    if (!/^\d{1,18}$/u.test(cursor)) throw new TypeError('会话同步游标无效')
    const { rows } = await pool.query<{ cursor: string; sequence: number; payload: MemoryTurn }>(`
      SELECT cursor::text,sequence,payload FROM gugu_sync.memory_history_turns
      WHERE owner_id=$1 AND cursor>$2 ORDER BY cursor LIMIT 1`, [owner, cursor])
    return rows.map(({ cursor, sequence, payload }) => ({ ...payload, cursor, sequence }))
  }

  async function compactable(owner: string, streamId: string, throughTurnId: string) {
    const { rows: [baseline] } = await pool.query<{ confirmed: number; summary: string | null }>(`
      SELECT w.confirmed,(SELECT c.delta->>'summary' FROM gugu_sync.memory_compaction_changes c
        JOIN gugu_sync.memory_compaction_jobs j ON c.job_id=j.id
        WHERE c.owner_id=w.owner_id AND j.stream_id=w.stream_id AND j.through=w.confirmed) AS summary
      FROM gugu_sync.memory_compaction_watermarks w WHERE w.owner_id=$1 AND w.stream_id=$2`, [owner, streamId])
    const previous = baseline?.confirmed ?? 0
    const { rows: [target] } = await pool.query<{ sequence: number }>(`
      SELECT sequence FROM gugu_sync.memory_history_turns WHERE owner_id=$1 AND stream_id=$2 AND turn_id=$3`, [owner, streamId, throughTurnId])
    if (!target || target.sequence <= previous) return null
    const { rows: covered } = await pool.query<{ sequence: number; payload: MemoryTurn; fingerprint: string }>(`
      WITH prefix AS (
        SELECT sequence,payload,fingerprint,SUM(octet_length(payload::text)) OVER (ORDER BY sequence) AS bytes
        FROM gugu_sync.memory_history_turns
        WHERE owner_id=$1 AND stream_id=$2 AND sequence>$3 AND sequence<=$4
        ORDER BY sequence LIMIT 100
      )
      SELECT sequence,payload,fingerprint FROM prefix WHERE bytes<=2000000 OR sequence=$3+1 ORDER BY sequence`,
    [owner, streamId, previous, target.sequence])
    if (!covered.length) return null
    const messages: MemoryCompactionPayload['messages'] = []
    for (const { payload } of covered) {
      const seen = new Set<string>()
      for (const message of payload.messages) {
        if (message.role === 'tool') continue
        const content = contentText((message.contentJson ?? message.content) as Json).trim()
        const identity = JSON.stringify([message.role, content])
        if (!content || seen.has(identity)) continue
        seen.add(identity)
        messages.push({ role: message.role, content })
      }
    }
    const payload = { previousSummary: baseline?.summary ?? null, messages }
    const sourceDigest = createHash('sha256').update(covered.map(turn => turn.fingerprint).join(':')).digest('hex')
    return { input: { streamId, previous, through: covered.at(-1)!.sequence, sourceDigest }, payload, target: target.sequence }
  }

  return { append, pull, compactable }
}
