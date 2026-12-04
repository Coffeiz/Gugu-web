import { createHash } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import type { Database } from '../data/schema.js'
import { applyWorkspaceRecord } from './records.js'
import type { WorkspaceData, WorkspaceKind, WorkspaceMutation } from './contract.js'

type Row = {
  record_id: number; kind: WorkspaceKind; sync_id: string; version: number
  operated_at: Date; cursor: string; data: WorkspaceData | null
}

export async function pushWorkspaceChange(db: Kysely<Database>, owner: string, mutation: WorkspaceMutation) {
  return db.transaction().execute(async tx => {
    const current = async () => (await sql<Row>`SELECT * FROM gugu_saas.workspace_sync_objects
      WHERE owner_id=${owner} AND kind=${mutation.kind} AND sync_id=${mutation.sync_id}`.execute(tx)).rows[0]
    const initial = await current()
    // 网页在行业务事务内产生同步事件，推送必须遵循相同的行锁 → 账号锁顺序。
    if (initial) {
      if (mutation.kind === 'note') {
        await tx.selectFrom('mind_nodes').select('id').where('user_id', '=', owner)
          .where('kind', '=', 'note').where('id', '=', initial.record_id).forUpdate().execute()
      } else {
        await tx.selectFrom('calendar_events').select('id').where('user_id', '=', owner)
          .where('id', '=', initial.record_id).forUpdate().execute()
      }
    }
    await sql`SELECT pg_advisory_xact_lock(hashtextextended('saas-workspace-sync:' || ${owner}::uuid::text, 0))`.execute(tx)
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
      await sql`SELECT set_config('gugu.workspace_sync_id', ${mutation.sync_id}, true),
        set_config('gugu.workspace_sync_time', ${time.toISOString()}, true)`.execute(tx)
      await applyWorkspaceRecord(tx, 'postgres', owner, mutation.kind, row?.record_id, mutation.data, time.toISOString())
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

export async function pullWorkspaceChanges(db: Kysely<Database>, owner: string, cursor: string, limit: number) {
  const { rows } = await sql<Row>`SELECT * FROM gugu_saas.workspace_sync_objects
    WHERE owner_id=${owner} AND cursor>${cursor} ORDER BY cursor LIMIT ${limit + 1}`.execute(db)
  const changes = rows.slice(0, limit).map(change)
  return { changes, next_cursor: changes.at(-1)?.cursor ?? cursor, has_more: rows.length > limit }
}

export async function workspaceHeads(db: Kysely<Database>, owner: string) {
  const { rows } = await sql<{ kind: WorkspaceKind; cursor: string }>`SELECT kind, max(cursor) AS cursor
    FROM gugu_saas.workspace_sync_objects WHERE owner_id=${owner} GROUP BY kind`.execute(db)
  return Object.fromEntries(rows.map(({ kind, cursor }) => [kind, cursor]))
}
