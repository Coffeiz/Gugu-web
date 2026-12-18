import { SqlClientRepository } from '../clients/repository.js'
import { ClientService } from '../clients/service.js'
import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import type { Database } from '../data/schema.js'
import { readCanvasSnapshot } from './canvas.js'
import { applyWorkspaceRecord } from './records.js'
import type { ContactMutation, WorkspaceData, WorkspaceKind, WorkspaceMutation } from './contract.js'

type Row = {
  record_id: number; kind: WorkspaceKind | 'contact'; sync_id: string; version: number
  operated_at: Date; cursor: string; data: WorkspaceData | ContactMutation['data']
}

export type WorkspaceSyncSchema = 'gugu_saas' | 'gugu_sync'
const table = (schema: WorkspaceSyncSchema, name: string) => sql.table(schema + '.' + name)
const feed = (kind: Row['kind'], schema: WorkspaceSyncSchema) => table(schema, kind === 'contact' ? 'contact_sync_objects' : kind === 'canvas' ? 'workspace_sync_canvases' : 'workspace_sync_objects')

async function lockWorkspaceOwner(db: Kysely<Database>, owner: string) {
  await sql`SELECT pg_advisory_xact_lock(hashtextextended('saas-workspace-sync:' || ${owner}::uuid::text, 0))`.execute(db)
}

async function publishWorkspaceChange(db: Kysely<Database>, owner: string, kind: WorkspaceKind,
  id: number, syncId: string | null = null, time: Date | null = null, schema: WorkspaceSyncSchema = 'gugu_saas') {
  if (kind === 'canvas') {
    const payload = await readCanvasSnapshot(db, 'postgres', owner, id, schema)
    await sql`INSERT INTO ${table(schema, 'workspace_sync_canvases')}(owner_id,sync_id,record_id,version,operated_at,data)
      VALUES (${owner},coalesce(${syncId}::uuid,gen_random_uuid()),${id},1,coalesce(${time}::timestamptz,clock_timestamp()),${payload === null ? null : JSON.stringify(payload)}::jsonb)
      ON CONFLICT(owner_id,record_id) DO UPDATE SET
        data=excluded.data,version=workspace_sync_canvases.version+1,cursor=excluded.cursor,
        operated_at=greatest(excluded.operated_at,workspace_sync_canvases.operated_at)
      WHERE workspace_sync_canvases.data IS DISTINCT FROM excluded.data OR ${syncId}::uuid IS NOT NULL`.execute(db)
    return
  }
  await sql`SELECT ${sql.ref(schema + '.capture_workspace_sync')}(${kind},${owner}::uuid,${id}::integer,${syncId}::uuid,${time}::timestamptz)`.execute(db)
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

export async function pushWorkspaceChange(db: Kysely<Database>, owner: string, mutation: WorkspaceMutation | ContactMutation, schema: WorkspaceSyncSchema = 'gugu_saas') {
  return db.transaction().execute(async tx => {
    if (mutation.kind === 'contact') {
      // 联系人改名或删除会更新关联项目与日历，必须保留它们的原生变更捕获。
      await sql`SELECT pg_advisory_xact_lock(1937338019::bigint)`.execute(tx)
    } else if (schema === 'gugu_sync') {
      await sql`SELECT gugu_sync.lock_workspace_writes(), set_config('gugu_sync.applying_workspace', '1', true)`.execute(tx)
    }
    const current = async () => (await sql<Row>`SELECT * FROM ${feed(mutation.kind, schema)}
      WHERE owner_id=${owner} AND kind=${mutation.kind} AND sync_id=${mutation.sync_id}`.execute(tx)).rows[0]
    await lockWorkspaceOwner(tx, owner)
    if (schema === 'gugu_sync' && mutation.kind === 'canvas') await drainEnterpriseCanvases(tx, owner)
    const fingerprint = createHash('sha256').update(JSON.stringify(mutation)).digest('hex')
    const receipt = (await sql<{ fingerprint: string; result: object }>`SELECT fingerprint,result
      FROM ${table(schema, 'workspace_sync_receipts')} WHERE owner_id=${owner} AND mutation_id=${mutation.mutation_id}`.execute(tx)).rows[0]
    if (receipt) return receipt.fingerprint === fingerprint ? { ...receipt.result, replayed: true } : { status: 'invalid' }
    const row = await current()
    const time = new Date(Math.min(Date.now(), Date.parse(mutation.operated_at)))
    const version = row?.version ?? 0
    const stale = version !== mutation.base_version
    if ((mutation.kind === 'contact' && stale) || (!row && (mutation.data === null || stale)) ||
        (stale && (!row || mutation.base_version <= 0 || mutation.base_version > version || time <= row.operated_at))) {
      return { status: 'conflict', current: row ? change(row) : null }
    }
    let next = row
    if (mutation.kind === 'contact') {
      const clients = new ClientService(new SqlClientRepository(tx, owner, 'postgres', () => new Date().toISOString()))
      await sql`SELECT set_config(${schema + '.contact_id'},${mutation.sync_id},true),
        set_config(${schema + '.contact_time'},${time.toISOString()},true)`.execute(tx)
      if (mutation.data === null) {
        if (row?.data) await clients.delete(row.record_id)
      } else if (row?.data) {
        const { name, ...fields } = mutation.data
        await clients.update(row.record_id, 'name' in row.data && row.data.name === name ? fields : mutation.data)
      } else await clients.create(mutation.data)
      next = await current()
    } else if (row?.data !== null || mutation.data !== null) {
      const id = await applyWorkspaceRecord(tx, 'postgres', owner, mutation.kind, row?.record_id, mutation.data, time.toISOString(), schema)
      if (id !== undefined) await publishWorkspaceChange(tx, owner, mutation.kind, id, mutation.sync_id, time, schema)
      next = await current()
    }
    if (!next) throw new Error('工作区同步缺少写入回执')
    const result = { status: 'applied', ...change(next) }
    await sql`INSERT INTO ${table(schema, 'workspace_sync_receipts')}(owner_id,mutation_id,fingerprint,result)
      VALUES (${owner},${mutation.mutation_id},${fingerprint},${JSON.stringify(result)}::jsonb)`.execute(tx)
    return result
  })
}

function change(row: Row) {
  const { kind, sync_id, version, cursor, data, operated_at } = row
  return { kind, sync_id, version, cursor, data, operated_at: operated_at.toISOString() }
}

const cloudFeed = (schema: WorkspaceSyncSchema) => sql`(
  SELECT owner_id,kind,sync_id,record_id,version,operated_at,cursor,data FROM ${table(schema, 'workspace_sync_objects')}
  UNION ALL SELECT owner_id,kind,sync_id,record_id,version,operated_at,cursor,data FROM ${table(schema, 'workspace_sync_canvases')}
) AS records`

async function enrollCloudCanvases(db: Kysely<Database>, owner: string, schema: WorkspaceSyncSchema) {
  const pending = () => sql<{ id: number; updated_at: Date }>`SELECT m.id,m.updated_at FROM public.mind_maps m
    WHERE m.user_id=${owner} AND m.deleted_at IS NULL AND NOT EXISTS (
      SELECT 1 FROM ${table(schema, 'workspace_sync_canvases')} c WHERE c.owner_id=m.user_id AND c.record_id=m.id
    ) ORDER BY m.id LIMIT 100`
  if (!(await pending().execute(db)).rows.length) return
  await db.transaction().execute(async tx => {
    await lockWorkspaceOwner(tx, owner)
    for (const row of (await pending().execute(tx)).rows)
      await publishWorkspaceChange(tx, owner, 'canvas', row.id, null, row.updated_at, schema)
  })
}

export async function pullWorkspaceChanges(db: Kysely<Database>, owner: string, cursor: string, limit: number, canvas = false, schema: WorkspaceSyncSchema = 'gugu_saas') {
  if (canvas) {
    if (schema === 'gugu_sync') await flushEnterpriseCanvases(db, owner)
    else await enrollCloudCanvases(db, owner, schema)
  }
  return pullFeed(db, owner, cursor, limit, canvas ? cloudFeed(schema) : feed('note', schema))
}

export function pullContactChanges(db: Kysely<Database>, owner: string, cursor: string, schema: WorkspaceSyncSchema = 'gugu_sync') {
  return pullFeed(db, owner, cursor, 1, feed('contact', schema))
}

async function pullFeed(db: Kysely<Database>, owner: string, cursor: string, limit: number, source: ReturnType<typeof feed>) {
  const { rows } = await sql<Row>`SELECT * FROM ${source}
    WHERE owner_id=${owner} AND cursor>${cursor} ORDER BY cursor LIMIT ${limit + 1}`.execute(db)
  const changes = rows.slice(0, limit).map(change)
  return { changes, next_cursor: changes.at(-1)?.cursor ?? cursor, has_more: rows.length > limit }
}

export async function workspaceHeads(db: Kysely<Database>, owner: string, schema: WorkspaceSyncSchema = 'gugu_saas') {
  if (schema === 'gugu_sync') await flushEnterpriseCanvases(db, owner)
  const { rows } = await sql<{ kind: WorkspaceKind; cursor: string }>`SELECT kind, max(cursor) AS cursor
    FROM ${cloudFeed(schema)} WHERE owner_id=${owner} GROUP BY kind`.execute(db)
  return Object.fromEntries(rows.map(({ kind, cursor }) => [kind, cursor]))
}

const dirtyCanvases = (owner: string) => sql<{ record_id: number; operated_at: Date }>`SELECT record_id,operated_at FROM gugu_sync.dirty_canvases
  WHERE owner_id=${owner} ORDER BY record_id LIMIT 100`

async function drainEnterpriseCanvases(tx: Transaction<Database>, owner: string) {
  for (;;) {
    const { rows } = await dirtyCanvases(owner).execute(tx)
    for (const { record_id, operated_at } of rows) {
      await publishWorkspaceChange(tx, owner, 'canvas', record_id, null, operated_at, 'gugu_sync')
      await sql`DELETE FROM gugu_sync.dirty_canvases WHERE owner_id=${owner} AND record_id=${record_id}`.execute(tx)
    }
    if (rows.length < 100) return
  }
}

async function flushEnterpriseCanvases(db: Kysely<Database>, owner: string) {
  if (!(await dirtyCanvases(owner).execute(db)).rows.length) return
  await db.transaction().execute(async tx => {
    await sql`SELECT gugu_sync.lock_workspace_writes()`.execute(tx)
    await lockWorkspaceOwner(tx, owner)
    await drainEnterpriseCanvases(tx, owner)
  })
}
