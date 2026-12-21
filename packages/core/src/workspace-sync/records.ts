import { resolveContactLink } from '../clients/link.js'
import type { WorkspaceSyncSchema } from './postgres.js'
import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import { databaseTime, utc, uuid } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { enqueueCalendarRagIndex } from '../calendar/create-store.js'
import { deleteCalendarEvent } from '../calendar/application/event-delete.js'
import { createBorrowedKyselyCalendarMutationStores } from '../calendar/mutation-store.js'
import { enqueueMindRagIndex } from '../mind/rag-index-job.js'
import { mindNotePlainText } from '../mind/note-create.js'
import { applyCanvasSnapshot, readCanvasSnapshot } from './canvas.js'
import { portableNote, workspaceData, type WorkspaceKind, type WorkspaceData } from './contract.js'

export type WorkspaceRecord = { id: number; data: WorkspaceData | null; version: number }
type Backend = 'sqlite' | 'postgres'

type ProjectLink = { id: number; sync_id: string }
async function sqliteProjectLinks(db: Kysely<Database>, owner: string) {
  return (await sql<ProjectLink>`SELECT CAST(json_extract(link.value,'$.id') AS integer) AS id, link.key AS sync_id
    FROM desktop_project_sync, json_each(state_json,'$.links') AS link
    WHERE user_id=${owner} AND json_extract(link.value,'$.version')>0 AND json_type(link.value,'$.base')='object'`.execute(db)).rows
}

async function localProjectId(db: Kysely<Database>, backend: Backend, owner: string, syncId: string, schema: WorkspaceSyncSchema) {
  if (backend === 'sqlite') return (await sqliteProjectLinks(db, owner)).find(link => link.sync_id === syncId)?.id
  const latest = (await sql<{ project_id: number; operation: string }>`SELECT project_id,operation
    FROM ${sql.table(schema + '.project_sync_changes')} WHERE owner_id=${owner} AND sync_id=${syncId}
    ORDER BY version DESC LIMIT 1`.execute(db)).rows[0]
  return latest?.operation === 'upsert' ? latest.project_id : undefined
}

export async function applyWorkspaceRecord(
  db: Transaction<Database>, backend: Backend, owner: string, kind: WorkspaceKind,
  id: number | undefined, data: WorkspaceData | null, operatedAt: string, schema: WorkspaceSyncSchema = 'gugu_saas',
): Promise<number | undefined> {
  if (kind === 'canvas') return applyCanvasSnapshot(db, backend, owner, id, data && workspaceData.canvas.parse(data), operatedAt, schema)
  const time = databaseTime(operatedAt, backend)
  if (!data) {
    if (id === undefined) return undefined
    if (kind === 'calendar') {
      const row = await db.selectFrom('calendar_events').select('version').where('user_id', '=', owner)
        .where('id', '=', id).where('deleted_at', 'is', null).executeTakeFirst()
      if (row) await deleteCalendarEvent(createBorrowedKyselyCalendarMutationStores(db, backend, () => operatedAt).delete,
        { ownerId: uuid(owner), eventId: id, version: Number(row.version) })
    } else {
      await db.updateTable('mind_nodes').set({ deleted_at: time, updated_at: time, version: sql<number>`version + 1` })
        .where('user_id', '=', owner).where('kind', '=', 'note').where('id', '=', id).execute()
      await enqueueMindRagIndex(db, backend, owner, 'note', String(id), time, 'delete')
    }
    return id
  }
  if (kind === 'calendar') {
    const { project_sync_id, ...calendar } = workspaceData.calendar.parse(data)
    const projectId = typeof project_sync_id === 'string' ? await localProjectId(db, backend, owner, project_sync_id, schema) : project_sync_id
    const existing = id === undefined ? undefined : await db.selectFrom('calendar_events')
      .select(['contact_id', 'contact_name']).where('user_id', '=', owner).where('id', '=', id).executeTakeFirst()
    const link = existing?.contact_id != null && existing.contact_name === calendar.contact_name
      ? existing : await resolveContactLink(db, owner, backend, { client: calendar.contact_name }, true)
    const fields = { ...calendar, ...link, deleted_at: null, ...(projectId !== undefined ? { project_id: projectId } : {}) }
    if (id === undefined) {
      const row = await db.insertInto('calendar_events').values({
        project_id: null, ...fields, user_id: owner, created_at: time, version: 1,
        idempotency_key: null, idempotency_fingerprint: null,
      }).returning('id').executeTakeFirstOrThrow()
      await enqueueCalendarRagIndex(db, backend, owner, String(row.id), sql`${time}`, 'create')
      return Number(row.id)
    }
    await db.updateTable('calendar_events').set({ ...fields, version: sql<number>`version + 1` })
      .where('user_id', '=', owner).where('id', '=', id).executeTakeFirstOrThrow()
    await enqueueCalendarRagIndex(db, backend, owner, String(id), sql`${time}`, 'update')
  } else {
    const note = workspaceData.note.parse(data)
    const markdown = portableNote(note.content_md)
    const plain = mindNotePlainText(markdown)
    const fields = {
      title: note.title, color: note.color, content_md: markdown, content_plain: plain,
      indexed_hash: createHash('sha256').update(plain).digest('hex'), indexed_at: null, deleted_at: null,
      updated_at: time,
      captured_at: databaseTime(note.captured_at, backend),
    }
    if (id === undefined) {
      const row = await db.insertInto('mind_nodes').values({
        ...fields, kind: 'note', user_id: owner, created_at: time, version: 1,
        ref_type: null, ref_id: null, ref_snapshot: null, origin: 'user',
      }).returning('id').executeTakeFirstOrThrow()
      await enqueueMindRagIndex(db, backend, owner, 'note', String(row.id), time, 'create')
      return Number(row.id)
    }
    await db.updateTable('mind_nodes').set({ ...fields, version: sql<number>`version + 1` })
      .where('user_id', '=', owner).where('kind', '=', 'note').where('id', '=', id).executeTakeFirstOrThrow()
    await enqueueMindRagIndex(db, backend, owner, 'note', String(id), time, 'update')
  }
  return id
}

export async function listWorkspaceRecordVersions(db: Kysely<Database>, owner: string, kind: WorkspaceKind) {
  if (kind === 'canvas') return (await sql<{ id: number; version: number; deleted_at: string | null }>`
    SELECT m.id,c.revision AS version,m.deleted_at FROM mind_maps m JOIN desktop_canvas_clock c
      ON c.user_id=m.user_id AND c.record_id=m.id WHERE m.user_id=${owner}`.execute(db)).rows
  if (kind === 'calendar') return db.selectFrom('calendar_events').select(['id', 'version', 'deleted_at'])
    .where('user_id', '=', owner).execute()
  return db.selectFrom('mind_nodes').select(['id', 'version', 'deleted_at'])
    .where('user_id', '=', owner).where('kind', '=', 'note').execute()
}

export async function readDesktopWorkspaceRecords(db: Kysely<Database>, owner: string, kind: WorkspaceKind, id?: number, encodeReference?: (kind: 'project' | 'event' | 'note', id: number) => string | null) {
  if (kind === 'canvas') {
    if (id === undefined) return []
    const { rows: [clock] } = await sql<{ revision: number }>`SELECT revision FROM desktop_canvas_clock
      WHERE user_id=${owner} AND record_id=${id}`.execute(db)
    return clock ? [{ id, version: clock.revision, data: await readCanvasSnapshot(db, 'sqlite', owner, id, undefined, encodeReference) }] : []
  }
  if (kind === 'calendar') {
    let query = db.selectFrom('calendar_events').select([
      'id', 'version', 'deleted_at', 'title', 'date', 'time', 'end_time', 'type', 'contact_name', 'description', 'project_id',
    ]).where('user_id', '=', owner)
    if (id !== undefined) query = query.where('id', '=', id)
    const links = encodeReference ? undefined : new Map((await sqliteProjectLinks(db, owner)).map(link => [link.id, link.sync_id]))
    return (await query.execute()).map(({ id, version, deleted_at, project_id, ...fields }): WorkspaceRecord => ({
      id: Number(id), version: Number(version), data: deleted_at ? null : workspaceData.calendar.parse({
        ...fields, project_sync_id: project_id === null ? null : (encodeReference ? encodeReference('project', Number(project_id)) : links?.get(Number(project_id))),
      }),
    }))
  }
  let query = db.selectFrom('mind_nodes').select([
    'id', 'version', 'deleted_at', 'title', 'captured_at', 'color', 'content_md',
  ]).where('user_id', '=', owner).where('kind', '=', 'note')
  if (id !== undefined) query = query.where('id', '=', id)
  return (await query.execute()).map(({ id, version, deleted_at, captured_at, ...fields }): WorkspaceRecord => ({
    id: Number(id), version: Number(version),
    data: deleted_at ? null : workspaceData.note.parse({
      ...fields, content_md: portableNote(fields.content_md), captured_at: new Date(utc(captured_at).replace(' ', 'T')).toISOString(),
    }),
  }))
}
