import { createHash } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { databaseTime, utc } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { mindNotePlainText } from '../mind/note-create.js'
import { portableNote, workspaceData, type WorkspaceKind, type WorkspaceData } from './contract.js'

export type WorkspaceRecord = { id: number; data: WorkspaceData | null; version: number }
type Backend = 'sqlite' | 'postgres'

export async function applyWorkspaceRecord(
  db: Kysely<Database>, backend: Backend, owner: string, kind: WorkspaceKind,
  id: number | undefined, data: WorkspaceData | null, operatedAt: string,
): Promise<number | undefined> {
  const time = backend === 'sqlite' ? databaseTime(operatedAt, backend) : new Date(operatedAt)
  if (!data) {
    if (id === undefined) return undefined
    if (kind === 'calendar') {
      await db.updateTable('calendar_events').set({ deleted_at: time, version: sql<number>`version + 1` })
        .where('user_id', '=', owner).where('id', '=', id).execute()
    } else {
      await db.updateTable('mind_nodes').set({ deleted_at: time, updated_at: time, version: sql<number>`version + 1` })
        .where('user_id', '=', owner).where('kind', '=', 'note').where('id', '=', id).execute()
    }
    return id
  }
  if (kind === 'calendar') {
    const fields = { ...workspaceData.calendar.parse(data), deleted_at: null }
    if (id === undefined) {
      const row = await db.insertInto('calendar_events').values({
        ...fields, user_id: owner, created_at: time, version: 1, project_id: null,
        idempotency_key: null, idempotency_fingerprint: null,
      }).returning('id').executeTakeFirstOrThrow()
      return Number(row.id)
    }
    await db.updateTable('calendar_events').set({ ...fields, version: sql<number>`version + 1` })
      .where('user_id', '=', owner).where('id', '=', id).executeTakeFirstOrThrow()
  } else {
    const note = workspaceData.note.parse(data)
    const markdown = portableNote(note.content_md)
    const plain = mindNotePlainText(markdown)
    const fields = {
      title: note.title, color: note.color, content_md: markdown, content_plain: plain,
      indexed_hash: createHash('sha256').update(plain).digest('hex'), indexed_at: null, deleted_at: null,
      updated_at: time,
      captured_at: backend === 'sqlite' ? databaseTime(note.captured_at, backend) : new Date(note.captured_at),
    }
    if (id === undefined) {
      const row = await db.insertInto('mind_nodes').values({
        ...fields, kind: 'note', user_id: owner, created_at: time, version: 1,
        ref_type: null, ref_id: null, ref_snapshot: null, origin: 'user',
      }).returning('id').executeTakeFirstOrThrow()
      return Number(row.id)
    }
    await db.updateTable('mind_nodes').set({ ...fields, version: sql<number>`version + 1` })
      .where('user_id', '=', owner).where('kind', '=', 'note').where('id', '=', id).executeTakeFirstOrThrow()
  }
  return id
}

export async function readWorkspaceRecords(db: Kysely<Database>, owner: string, kind: WorkspaceKind, id?: number) {
  if (kind === 'calendar') {
    let query = db.selectFrom('calendar_events').select([
      'id', 'version', 'deleted_at', 'title', 'date', 'time', 'end_time', 'type', 'contact_name', 'description',
    ]).where('user_id', '=', owner)
    if (id !== undefined) query = query.where('id', '=', id)
    return (await query.execute()).map(({ id, version, deleted_at, ...fields }): WorkspaceRecord => ({
      id: Number(id), version: Number(version), data: deleted_at ? null : workspaceData.calendar.parse(fields),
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
