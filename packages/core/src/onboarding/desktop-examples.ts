import { sql, type Kysely, type Transaction } from 'kysely'
import { z } from 'zod'
import { createCalendarEvent } from '../calendar/application/event-create.js'
import { createBorrowedCalendarCreateStore, enqueueCalendarRagIndex } from '../calendar/create-store.js'
import { CoreError } from '../contracts/index.js'
import { databaseTime } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { noteColorValue } from '../mind/note-colors.js'
import { prepareMindNoteCreate } from '../mind/note-create.js'
import { createBorrowedSqlMindNoteInserter } from '../mind/note-postgres-sqlite.js'
import { enqueueMindRagIndex } from '../mind/rag-index-job.js'
import { projectColorValue } from '../projects/colors.js'
import { prepareProjectCreate } from '../projects/domain.js'
import { SqlProjectRepository } from '../projects/repository.js'
import { dateKeyInTimeZone } from '../shared/date-time.js'
import { examples } from './examples.js'

type Tx = Transaction<Database>
const marker = 'desktop_examples_v1'
const ids = z.tuple([z.number().int().positive(), z.number().int().positive(),
  z.number().int().positive(), z.number().int().positive()])

export async function desktopExampleState(db: Kysely<Database>) {
  const { rows } = await sql<{ value: string }>`SELECT value FROM core_runtime_meta WHERE key=${marker}`.execute(db)
  const value = rows[0]?.value
  if (value === 'pending') return { pending: true }
  if (value?.startsWith('[')) return { seeded: true, project_id: ids.parse(JSON.parse(value))[0] }
  return {}
}

export async function markNewDesktopLibrary(db: Kysely<Database>) {
  await sql`INSERT INTO core_runtime_meta(key,value) VALUES (${marker},'pending')`.execute(db)
}

export async function skipPendingExamples(tx: Tx) {
  await sql`UPDATE core_runtime_meta SET value='skipped' WHERE key=${marker} AND value='pending'`.execute(tx)
}

async function clearExamples(tx: Tx, owner: string, value: string, now: Date) {
  const [project, event, workspace, welcome] = ids.parse(JSON.parse(value))
  const stamp = databaseTime(now.toISOString(), 'sqlite')
  let removed = 0
  for (const id of [workspace, welcome]) {
    const row = await tx.updateTable('mind_nodes').set({ deleted_at: stamp, updated_at: stamp, version: 2 })
      .where('user_id', '=', owner).where('id', '=', id).where('kind', '=', 'note')
      .where('version', '=', 1).where('deleted_at', 'is', null).returning('id').executeTakeFirst()
    if (row) {
      await enqueueMindRagIndex(tx, 'sqlite', owner, 'note', String(id), stamp, 'delete')
      removed++
    }
  }
  const deleted = await tx.updateTable('calendar_events').set({ deleted_at: stamp, version: 2 })
    .where('user_id', '=', owner).where('id', '=', event).where('project_id', '=', project)
    .where('version', '=', 1).where('deleted_at', 'is', null)
    .where('id', 'not in', tx.selectFrom('scheduled_tasks').select('event_id').where('user_id', '=', owner).where('event_id', 'is not', null))
    .returning('id').executeTakeFirst()
  if (deleted) {
    await enqueueCalendarRagIndex(tx, 'sqlite', owner, String(event), sql`${stamp}`, 'delete')
    removed++
  }
  // 普通项目删除会级联关联日程，调试清理必须保留后来添加的活动。
  const row = await tx.updateTable('projects').set({ deleted_at: stamp, updated_at: stamp, version: 2 })
    .where('user_id', '=', owner).where('id', '=', project).where('version', '=', 1).where('deleted_at', 'is', null)
    .where('id', 'not in', tx.selectFrom('mind_maps').select('project_id').where('user_id', '=', owner)
      .where('project_id', '=', project).where('deleted_at', 'is', null))
    .where('id', 'not in', tx.selectFrom('calendar_events').select('project_id').where('user_id', '=', owner)
      .where('project_id', '=', project).where('deleted_at', 'is', null)).returning('id').executeTakeFirst()
  return removed + Number(Boolean(row))
}

export async function desktopExamples(tx: Tx, ownerId: string, action: 'auto' | 'seed' | 'clear',
  locale: unknown, timezone: string | null, now = new Date()) {
  const owner = ownerId.replaceAll('-', '')
  const { rows } = await sql<{ value: string | null }>`SELECT (SELECT value FROM core_runtime_meta WHERE key=${marker}) AS value
    FROM core_runtime_meta WHERE key='owner_id' AND value=${ownerId}`.execute(tx)
  if (!rows.length) throw new CoreError('invalid_request', '资料库归属不匹配')
  const value = rows[0]!.value
  if (action === 'auto' && value !== 'pending') return
  const hasBatch = value?.startsWith('[')
  if (action === 'clear') {
    if (!value || !hasBatch) return { removed: 0 }
    const removed = await clearExamples(tx, owner, value, now)
    await sql`UPDATE core_runtime_meta SET value='cleared' WHERE key=${marker}`.execute(tx)
    return { removed }
  }
  if (hasBatch) return { existing: true }
  if (locale !== 'zh-CN' && locale !== 'ja-JP' && locale !== 'en-US')
    throw new CoreError('invalid_request', '示例语言无效')
  const copy = examples[locale]
  const date = dateKeyInTimeZone(now, timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
  const clock = () => now.toISOString()
  let counter = 0
  const stages = copy.stages.map(({ label, tasks }, index) => ({
    key: `s${index + 1}`, label,
    todos: tasks.map(text => ({ id: `t${++counter}`, text, done: counter === 1 })),
  }))
  const project = await new SqlProjectRepository(tx, owner, 'sqlite', clock).create(prepareProjectCreate({
    name: copy.project, start_date: date, status: 'active', priority: 'medium', color: projectColorValue('teal'),
    stages, current_stage: stages[0]!.key, progress: Math.round(100 / stages.length / stages[0]!.todos.length),
  }))
  const { event } = await createCalendarEvent(createBorrowedCalendarCreateStore(tx, 'sqlite', clock), {
    ownerId, input: { title: copy.event, date, project_id: project.id, description: copy.description },
  })
  const insert = createBorrowedSqlMindNoteInserter(tx, 'sqlite', clock)
  const batch = [project.id, event.id]
  for (const [index, note] of copy.notes.entries()) {
    const contentMd = note.body.replace('{{project}}', `[[project:${project.id}|${copy.project}]]`)
      .replace('{{event}}', `[[event:${event.id}|${copy.event}]]`)
    const created = await insert(ownerId, prepareMindNoteCreate({
      title: note.title, contentMd, color: noteColorValue(index ? 'sage' : 'amber'),
    }, now), null)
    batch.push(created.id)
  }
  await sql`INSERT INTO core_runtime_meta(key,value) VALUES (${marker},${JSON.stringify(batch)})
    ON CONFLICT(key) DO UPDATE SET value=excluded.value`.execute(tx)
  return { created: true }
}
