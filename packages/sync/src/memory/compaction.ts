import { randomUUID } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { memoryDeviceAuthorized, memoryTransaction } from '#memory-transaction'

export type MemoryCompactionInput = {
  streamId: string
  previous: number
  through: number
  sourceDigest: string
}

export type MemoryCompactionLease = MemoryCompactionInput & {
  id: string
  token: string
  worker: string
}

export type MemoryCompactionPayload = {
  previousSummary: string | null
  messages: Array<{ role: 'user' | 'assistant'; content: string }>
}

type Job = {
  id: string
  stream_id: string
  previous: number
  through: number
  source_digest: string
  attempted: string[]
  payload: MemoryCompactionPayload | null
}

const channel = 'gugu_webhost_sync'

/** 在宿主已有的同步 schema 下保存已确认水位、租约和提交回执。 */
export async function installMemoryCompaction(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_compaction_watermarks (
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      stream_id uuid NOT NULL,
      confirmed integer NOT NULL DEFAULT 0,
      PRIMARY KEY (owner_id, stream_id)
    );
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_compaction_jobs (
      id uuid PRIMARY KEY,
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      stream_id uuid NOT NULL,
      previous integer NOT NULL,
      through integer NOT NULL CHECK (through > previous),
      source_digest text NOT NULL,
      attempted text[] NOT NULL DEFAULT '{}',
      worker text,
      lease_token uuid,
      lease_until timestamptz,
      payload jsonb,
      UNIQUE (owner_id, stream_id, previous),
      FOREIGN KEY (owner_id, stream_id) REFERENCES gugu_sync.memory_compaction_watermarks(owner_id, stream_id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_compaction_changes (
      cursor bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      job_id uuid NOT NULL UNIQUE REFERENCES gugu_sync.memory_compaction_jobs(id) ON DELETE CASCADE,
      delta jsonb NOT NULL
    );
    CREATE INDEX IF NOT EXISTS memory_compaction_changes_owner_cursor
      ON gugu_sync.memory_compaction_changes(owner_id, cursor);
    ALTER TABLE gugu_sync.memory_compaction_jobs ADD COLUMN IF NOT EXISTS payload jsonb;
  `)
}

export function createMemoryCompactionStore(pool: Pool) {
  async function enqueue(owner: string, input: MemoryCompactionInput, payload?: MemoryCompactionPayload) {
    if (!Number.isSafeInteger(input.previous) || !Number.isSafeInteger(input.through)
      || input.previous < 0 || input.through <= input.previous || input.through > 2_147_483_647
      || !/^[0-9a-f]{64}$/u.test(input.sourceDigest)) throw new TypeError('记忆压缩水位无效')
    return memoryTransaction(pool, owner, async db => {
      if (!await memoryDeviceAuthorized(db, owner)) return null
      const { streamId, previous, through, sourceDigest } = input
      await db.query(`INSERT INTO gugu_sync.memory_compaction_watermarks(owner_id,stream_id,confirmed)
        VALUES($1,$2,0) ON CONFLICT DO NOTHING`, [owner, streamId])
      const { rows: [current] } = await db.query<{ confirmed: number }>(`SELECT confirmed
        FROM gugu_sync.memory_compaction_watermarks WHERE owner_id=$1 AND stream_id=$2`, [owner, streamId])
      if (current?.confirmed !== previous) return null

      const { rows: [job] } = await db.query<{ id: string }>(`INSERT INTO gugu_sync.memory_compaction_jobs
        (id,owner_id,stream_id,previous,through,source_digest,payload) VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (owner_id,stream_id,previous) DO NOTHING RETURNING id`,
      [randomUUID(), owner, streamId, previous, through, sourceDigest, payload ? JSON.stringify(payload) : null])
      if (job) await db.query('SELECT pg_notify($1,$2)', [channel, owner + ':memory'])
      return job?.id ?? null
    })
  }

  async function claim(owner: string, worker: string, orderedWorkers: readonly string[], leaseSeconds: number) {
    if (!Number.isSafeInteger(leaseSeconds) || leaseSeconds < 1 || leaseSeconds > 900)
      throw new TypeError('记忆压缩租约无效')
    return memoryTransaction(pool, owner, async db => {
      if (!await memoryDeviceAuthorized(db, owner, worker === 'webhost' ? undefined : worker)) return null
      const { rows: [job] } = await db.query<Job>(`
        SELECT job.id,job.stream_id,job.previous,job.through,job.source_digest,job.attempted,job.payload
        FROM gugu_sync.memory_compaction_jobs job
        JOIN gugu_sync.memory_compaction_watermarks watermark USING(owner_id,stream_id)
        WHERE job.owner_id=$1 AND job.previous=watermark.confirmed
          AND (job.lease_until IS NULL OR job.lease_until <= clock_timestamp())
          AND $2=(SELECT candidate FROM unnest($3::text[]) WITH ORDINALITY AS available(candidate, position)
            WHERE NOT (candidate = ANY(job.attempted)) ORDER BY position LIMIT 1)
        ORDER BY job.id LIMIT 1`, [owner, worker, orderedWorkers])
      if (!job) return null

      const token = randomUUID()
      await db.query(`UPDATE gugu_sync.memory_compaction_jobs SET worker=$2,lease_token=$3,
        lease_until=clock_timestamp()+make_interval(secs => $4),attempted=array_append(attempted,$2)
        WHERE id=$1`, [job.id, worker, token, leaseSeconds])
      return { id: job.id, token, worker, streamId: job.stream_id, previous: job.previous,
        through: job.through, sourceDigest: job.source_digest, payload: job.payload } satisfies MemoryCompactionLease & { payload: MemoryCompactionPayload | null }
    })
  }

  async function finish(owner: string, lease: MemoryCompactionLease, delta: Record<string, unknown> | null) {
    return memoryTransaction(pool, owner, async db => {
      const { rows: [receipt] } = await db.query<{ cursor: string }>(`SELECT c.cursor::text
        FROM gugu_sync.memory_compaction_changes c JOIN gugu_sync.memory_compaction_jobs job ON job.id=c.job_id
        WHERE c.owner_id=$1 AND c.job_id=$2 AND job.worker=$3 AND job.lease_token=$4`,
      [owner, lease.id, lease.worker, lease.token])
      if (receipt) return { status: 'applied', cursor: receipt.cursor } as const

      if (!await memoryDeviceAuthorized(db, owner, lease.worker === 'webhost' ? undefined : lease.worker))
        return { status: 'stale' } as const
      const { rows: [job] } = await db.query<Job>(`SELECT job.* FROM gugu_sync.memory_compaction_jobs job
        JOIN gugu_sync.memory_compaction_watermarks watermark USING(owner_id,stream_id)
        WHERE job.owner_id=$1 AND job.id=$2 AND job.worker=$3 AND job.lease_token=$4
          AND job.lease_until > clock_timestamp() AND job.previous=watermark.confirmed`,
      [owner, lease.id, lease.worker, lease.token])
      if (!job || job.stream_id !== lease.streamId || job.previous !== lease.previous || job.through !== lease.through
        || job.source_digest !== lease.sourceDigest) return { status: 'stale' } as const

      if (delta === null) {
        await db.query('UPDATE gugu_sync.memory_compaction_jobs SET lease_until=NULL,lease_token=NULL WHERE id=$1', [job.id])
        await db.query('SELECT pg_notify($1,$2)', [channel, owner + ':memory'])
        return { status: 'retry' } as const
      }
      const { rows: [change] } = await db.query<{ cursor: string }>(`
        INSERT INTO gugu_sync.memory_compaction_changes(owner_id,job_id,delta) VALUES($1,$2,$3)
        RETURNING cursor::text`, [owner, job.id, JSON.stringify(delta)])
      if (!change) throw new Error('记忆压缩增量写入失败')
      await db.query(`UPDATE gugu_sync.memory_compaction_watermarks SET confirmed=$3
        WHERE owner_id=$1 AND stream_id=$2`, [owner, job.stream_id, job.through])
      await db.query('SELECT pg_notify($1,$2)', [channel, owner + ':memory'])
      return { status: 'applied', cursor: change.cursor } as const
    })
  }

  async function pull(owner: string, cursor: string) {
    if (!/^\d{1,18}$/u.test(cursor)) throw new TypeError('记忆压缩游标无效')
    const result = await pool.query(`
      SELECT c.cursor::text, j.stream_id AS "streamId", j.previous, j.through,
        j.source_digest AS "sourceDigest", c.delta
      FROM gugu_sync.memory_compaction_changes c
      JOIN gugu_sync.memory_compaction_jobs j ON j.id=c.job_id
      WHERE c.owner_id=$1 AND c.cursor>$2 ORDER BY c.cursor LIMIT 50`, [owner, cursor])
    return result.rows
  }

  async function notify(owner: string) {
    await pool.query('SELECT pg_notify($1,$2)', [channel, owner + ':memory'])
  }

  async function covers(owner: string, streamId: string, through: number) {
    return Boolean((await pool.query(`SELECT 1 FROM gugu_sync.memory_compaction_jobs
      WHERE owner_id=$1 AND stream_id=$2 AND through>=$3 LIMIT 1`, [owner, streamId, through])).rowCount)
  }

  async function nextExpiry(owner: string) {
    const { rows: [lease] } = await pool.query<{ token: string; delay: number }>(`
      SELECT j.lease_token::text AS token,
        ceil(extract(epoch FROM j.lease_until-clock_timestamp())*1000)::int AS delay
      FROM gugu_sync.memory_compaction_jobs j
      JOIN gugu_sync.memory_compaction_watermarks w USING(owner_id,stream_id)
      WHERE j.owner_id=$1 AND j.previous=w.confirmed AND j.lease_until>clock_timestamp()
      ORDER BY j.lease_until LIMIT 1`, [owner])
    return lease ?? null
  }

  return { enqueue, claim, finish, pull, notify, covers, nextExpiry }
}
