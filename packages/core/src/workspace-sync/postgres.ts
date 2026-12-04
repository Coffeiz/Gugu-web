import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import type { Database } from '../data/schema.js'
import { readCanvasSnapshot } from './canvas.js'
import { applyWorkspaceRecord } from './records.js'
import type { WorkspaceData, WorkspaceKind, WorkspaceMutation } from './contract.js'

type Row = {
  record_id: number; kind: WorkspaceKind; sync_id: string; version: number
  operated_at: Date; cursor: string; data: WorkspaceData | null
}

const feed = (kind: WorkspaceKind) => sql.table(kind === 'canvas' ? 'gugu_saas.workspace_sync_canvases' : 'gugu_saas.workspace_sync_objects')

async function lockWorkspaceOwner(db: Kysely<Database>, owner: string) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('saas-workspace-sync:' || ${owner}::uuid::text, 0))`.execute(db)
}

async function publishWorkspaceChange(db: Kysely<Database>, owner: string, kind: WorkspaceKind,
  id: number, syncId: string | null = null, time: Date | null = null) {
  if (kind === 'canvas') {
    const payload = await readCanvasSnapshot(db, 'postgres', owner, id)
    await sql`INSERT INTO gugu_saas.workspace_sync_canvases(owner_id,sync_id,record_id,version,operated_at,data)
      VALUES (${owner},coalesce(${syncId}::uuid,gen_random_uuid()),${id},1,coalesce(${time}::timestamptz,clock_timestamp()),${payload === null ? null : JSON.stringify(payload)}::jsonb)
      ON CONFLICT(owner_id,record_id) DO UPDATE SET
        data=excluded.data,version=workspace_sync_canvases.version+1,cursor=excluded.cursor,
        operated_at=greatest(excluded.operated_at,workspace_sync_canvases.operated_at)
      WHERE workspace_sync_canvases.data IS DISTINCT FROM excluded.data OR ${syncId}::uuid IS NOT NULL`.execute(db)
    return
  }
  await sql`SELECT gugu_saas.capture_workspace_sync(${kind},${owner}::uuid,${id}::integer,${syncId}::uuid,${time}::timestamptz)`.execute(db)
}

export async function writeWorkspaceRecord<T>(db: Kysely<Database>, owner: string, kind: WorkspaceKind,
  write: (tx: Transaction<Database>) => Promise<{ result: T; id?: number | number[] }>) {
  return db.transaction().execute(async tx => {
    await lockWorkspaceOwner(tx, owner)
    const { result, id } = await write(tx)
    for (const recordId of id === undefined ? [] : Array.isArray(id) ? new Set(id) : [id])
      await publishWorkspaceChange(tx, owner, kind, recordId)
    return result
  })
}

export async function pushWorkspaceChange(db: Kysely<Database>, owner: string, mutation: WorkspaceMutation) {
  return db.transaction().execute(async tx => {
    const current = async () => (await sql<Row>`SELECT * FROM ${feed(mutation.kind)}
      WHERE owner_id=${owner} AND kind=${mutation.kind} AND sync_id=${mutation.sync_id}`.execute(tx)).rows[0]
    await lockWorkspaceOwner(tx, owner)
    const fingerprint = createHash('sha256').update(JSON.stringify(mutation)).digest('hex')
    const receipt = (await sql<{ fingerprint: string; result: object }>`SELECT fingerprint,result
      FROM gugu_saas.workspace_sync_receipts WHERE owner_id=${owner} AND mutation_id=${mutation.mutation_id}`.execute(tx)).rows[0]
    if (receipt) return receipt.fingerprint === fingerprint ? { ...receipt.result, replayed: true } : { status: 'invalid' }
    const row = await current()
    const time = new Date(Math.min(Date.now(), Date.parse(mutation.operated_at)))
    const version = row?.version ?? 0
    const stale = version !== mutation.base_version
    if ((!row && (mutation.data === null || stale)) ||
        (stale && (!row || mutation.base_version <= 0 || mutation.base_version > version || time <= row.operated_at))) {
      return { status: 'conflict', current: row ? change(row) : null }
    }
    let next = row
    if (row?.data !== null || mutation.data !== null) {
      const id = await applyWorkspaceRecord(tx, 'postgres', owner, mutation.kind, row?.record_id, mutation.data, time.toISOString())
      if (id !== undefined) await publishWorkspaceChange(tx, owner, mutation.kind, id, mutation.sync_id, time)
      next = await current()
    }
    if (!next) throw new Error('工作区同步缺少写入回执')
    const result = { status: 'applied', ...change(next) }
    await sql`INSERT INTO gugu_saas.workspace_sync_receipts(owner_id,mutation_id,fingerprint,result)
      VALUES (${owner},${mutation.mutation_id},${fingerprint},${JSON.stringify(result)}::jsonb)`.execute(tx)
    return result
  })
}

function change(row: Row) {
  const { record_id: _, ...result } = row
  return { ...result, operated_at: row.operated_at.toISOString() }
}

const cloudFeed = sql`(
  SELECT owner_id,kind,sync_id,record_id,version,operated_at,cursor,data FROM gugu_saas.workspace_sync_objects
  UNION ALL SELECT owner_id,kind,sync_id,record_id,version,operated_at,cursor,data FROM gugu_saas.workspace_sync_canvases
) AS records`

async function enrollCloudCanvases(db: Kysely<Database>, owner: string) {
  const pending = () => sql<{ id: number; updated_at: Date }>`SELECT m.id,m.updated_at FROM public.mind_maps m
    WHERE m.user_id=${owner} AND m.deleted_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM gugu_saas.workspace_sync_canvases c WHERE c.owner_id=m.user_id AND c.record_id=m.id
    ) ORDER BY m.id LIMIT 100`
  if (!(await pending().execute(db)).rows.length) return
  await db.transaction().execute(async tx => {
    await lockWorkspaceOwner(tx, owner)
    for (const row of (await pending().execute(tx)).rows)
      await publishWorkspaceChange(tx, owner, 'canvas', row.id, null, row.updated_at)
  })
}

export async function pullWorkspaceChanges(db: Kysely<Database>, owner: string, cursor: string, limit: number, canvas = false) {
  if (canvas) await enrollCloudCanvases(db, owner)
  const { rows } = await sql<Row>`SELECT * FROM ${canvas ? cloudFeed : feed('note')}
    WHERE owner_id=${owner} AND cursor>${cursor} ORDER BY cursor LIMIT ${limit + 1}`.execute(db)
  const changes = rows.slice(0, limit).map(change)
  return { changes, next_cursor: changes.at(-1)?.cursor ?? cursor, has_more: rows.length > limit }
}

export async function workspaceHeads(db: Kysely<Database>, owner: string) {
  const { rows } = await sql<{ kind: WorkspaceKind; cursor: string }>`SELECT kind, max(cursor) AS cursor
    FROM ${cloudFeed} WHERE owner_id=${owner} GROUP BY kind`.execute(db)
  return Object.fromEntries(rows.map(({ kind, cursor }) => [kind, cursor]))
}
