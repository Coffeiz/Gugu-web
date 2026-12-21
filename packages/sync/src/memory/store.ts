import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import { memoryDeviceAuthorized, memoryTransaction } from '#memory-transaction'
import { parseMemoryMutation, type MemoryMutation, type MemoryRecordVersion } from '@gugu/sync/memory/records'

type Result = { status: 'applied' | 'conflict'; current: MemoryRecordVersion; cursor?: string }

export async function installMemoryRecords(db: PoolClient) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_changes (
      cursor bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      file text NOT NULL,
      key text NOT NULL,
      version integer NOT NULL,
      value text,
      UNIQUE(owner_id,file,key,version)
    );
    CREATE INDEX IF NOT EXISTS memory_changes_owner_cursor ON gugu_sync.memory_changes(owner_id,cursor);
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_mutation_receipts (
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      mutation_id uuid NOT NULL,
      digest text NOT NULL,
      result jsonb NOT NULL,
      PRIMARY KEY(owner_id,mutation_id)
    );
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_devices (
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      device_id uuid NOT NULL,
      PRIMARY KEY(owner_id,device_id)
    );
    ALTER TABLE gugu_sync.memory_devices ADD COLUMN IF NOT EXISTS connected_at timestamptz;
    ALTER TABLE gugu_sync.memory_devices ADD COLUMN IF NOT EXISTS available_until timestamptz;
    CREATE TABLE IF NOT EXISTS gugu_sync.memory_host_replica (
      owner_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      state jsonb NOT NULL
    );
    ALTER TABLE gugu_sync.memory_host_replica ADD COLUMN IF NOT EXISTS history jsonb
      NOT NULL DEFAULT '{"upload":"0","download":"0","summaries":"0"}'::jsonb;
  `)
}

function digest(mutation: MemoryMutation) {
  return createHash('sha256').update(JSON.stringify([mutation.file, mutation.key, mutation.value, mutation.baseVersion])).digest('hex')
}

export function createMemoryRecordStore(pool: Pool) {
  async function push(owner: string, input: unknown, device?: string) {
    const mutation = parseMemoryMutation(input)
    if (!mutation) return null
    const fingerprint = digest(mutation)
    return memoryTransaction(pool, owner, async db => {
      if (device !== undefined && !await memoryDeviceAuthorized(db, owner, device)) return null
      const { rows: [receipt] } = await db.query<{ digest: string; result: Result }>(`
        SELECT digest,result FROM gugu_sync.memory_mutation_receipts WHERE owner_id=$1 AND mutation_id=$2`,
      [owner, mutation.mutationId])
      if (receipt) return receipt.digest === fingerprint ? receipt.result : null
      const { rows: [current] } = await db.query<MemoryRecordVersion>(`
        SELECT file,key,version,value FROM gugu_sync.memory_changes
        WHERE owner_id=$1 AND file=$2 AND key=$3 ORDER BY version DESC LIMIT 1`, [owner, mutation.file, mutation.key])
      const head = current ?? { file: mutation.file, key: mutation.key, version: 0, value: null }
      const result: Result = { status: 'applied', current: head }
      if (head.value !== mutation.value) {
        if (head.version !== mutation.baseVersion) {
          result.status = 'conflict'
        } else {
          const { rows: [change] } = await db.query<MemoryRecordVersion & { cursor: string }>(`
            INSERT INTO gugu_sync.memory_changes(owner_id,file,key,version,value)
            VALUES($1,$2,$3,$4,$5) RETURNING cursor::text,file,key,version,value`,
          [owner, mutation.file, mutation.key, head.version + 1, mutation.value])
          const { cursor, ...record } = change
          result.current = record
          result.cursor = cursor
          await db.query('SELECT pg_notify($1,$2)', ['gugu_webhost_sync', owner + ':memory'])
        }
      }
      await db.query(`INSERT INTO gugu_sync.memory_mutation_receipts(owner_id,mutation_id,digest,result)
        VALUES($1,$2,$3,$4)`, [owner, mutation.mutationId, fingerprint, JSON.stringify(result)])
      return result
    })
  }

  async function pull(owner: string, cursor: string) {
    if (!/^\d{1,18}$/u.test(cursor)) return null
    const { rows } = await pool.query<MemoryRecordVersion & { cursor: string }>(`
      SELECT cursor::text,file,key,version,value FROM gugu_sync.memory_changes
      WHERE owner_id=$1 AND cursor>$2 ORDER BY cursor LIMIT 11`, [owner, cursor])
    const changes = []
    let bytes = 0
    for (const row of rows.slice(0, 10)) {
      bytes += Buffer.byteLength(row.value ?? '')
      if (changes.length && bytes > 2_000_000) break
      changes.push(row)
    }
    return { changes, cursor: changes.at(-1)?.cursor ?? cursor, hasMore: rows.length > changes.length }
  }

  async function enabled(owner: string, device: string) {
    return memoryDeviceAuthorized(pool, owner, device)
  }

  async function hasEnabledDevice(owner: string) {
    return memoryDeviceAuthorized(pool, owner)
  }

  async function setEnabled(owner: string, device: string, value: boolean) {
    return memoryTransaction(pool, owner, async db => {
      await db.query(value
        ? 'INSERT INTO gugu_sync.memory_devices(owner_id,device_id) VALUES($1,$2) ON CONFLICT DO NOTHING'
        : 'DELETE FROM gugu_sync.memory_devices WHERE owner_id=$1 AND device_id=$2', [owner, device])
      if (!value) {
        const released = await db.query(`UPDATE gugu_sync.memory_compaction_jobs SET lease_until=NULL,lease_token=NULL
          WHERE owner_id=$1 AND worker=$2 AND lease_until>now()
          AND NOT EXISTS (SELECT 1 FROM gugu_sync.memory_compaction_changes c WHERE c.job_id=memory_compaction_jobs.id)`, [owner, device])
        if (released.rowCount) await db.query('SELECT pg_notify($1,$2)', ['gugu_webhost_sync', owner + ':memory'])
      }
      return value
    })
  }

  async function markOnline(owner: string, device: string, connected: boolean) {
    const online = await pool.query(`UPDATE gugu_sync.memory_devices SET
      connected_at=CASE WHEN $3 OR connected_at IS NULL OR available_until <= now() THEN now() ELSE connected_at END,
      available_until=now()+interval '75 seconds'
      WHERE owner_id=$1 AND device_id=$2`, [owner, device, connected])
    if (connected && online.rowCount) await memoryTransaction(pool, owner, async db => {
      await db.query(`UPDATE gugu_sync.memory_compaction_jobs j SET attempted=array_remove(j.attempted,$2)
        FROM gugu_sync.memory_compaction_watermarks w
        WHERE w.owner_id=j.owner_id AND w.stream_id=j.stream_id AND j.previous=w.confirmed
          AND j.owner_id=$1 AND $2=ANY(j.attempted) AND (j.lease_until IS NULL OR j.lease_until<=now())`, [owner, device])
    })
  }

  async function desktopCandidates(owner: string) {
    const { rows } = await pool.query<{ device: string }>(`SELECT device_id::text AS device
      FROM gugu_sync.memory_devices WHERE owner_id=$1 AND available_until>now()
      ORDER BY connected_at DESC, device_id DESC`, [owner])
    return rows.map(row => row.device)
  }

  return { push, pull, enabled, hasEnabledDevice, setEnabled, markOnline, desktopCandidates }
}
