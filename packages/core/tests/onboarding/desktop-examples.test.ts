import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { createSqlMindNoteReader } from '../../src/mind/note-read.js'
import { desktopOnboarding } from '../../src/onboarding/desktop.js'
import { desktopExamples, markNewDesktopLibrary, skipPendingExamples } from '../../src/onboarding/desktop-examples.js'

async function library() {
  const dir = await mkdtemp(join(tmpdir(), 'desktop-examples-'))
  const path = join(dir, 'core.db')
  await initializeSqlite(path)
  const { runtime, ownerId } = await openSqliteRuntime(path)
  const db = runtime.db
  const save = (patch: Record<string, unknown>, dev = false) => desktopOnboarding(db, ownerId, { patch }, dev)
  const notes = () => createSqlMindNoteReader(db, 'sqlite').list(ownerId, 10, 0)
  const close = async () => { await runtime.close(); await rm(dir, { recursive: true }) }
  return { db, ownerId, save, notes, close }
}

it.each([
  ['zh-CN', '整理我的工作空间', '整理近期计划', '你好，我是咕咕'],
  ['ja-JP', 'ワークスペースを整える', '直近の予定を整理する', 'はじめまして、GUGUです'],
  ['en-US', 'Organize my workspace', 'Review upcoming plans', 'Hi, I’m GUGU'],
])('首次引导 %s 只创建一组关联数据', async (exampleLocale, name, title, welcome) => {
  const { db, save, notes, close, ownerId } = await library()
  try {
    await markNewDesktopLibrary(db)
    await save({ current_step: 'style', exampleLocale })
    expect(await notes()).toHaveLength(0)
    const finish = () => save({ completed_at: new Date().toISOString(), exampleLocale })
    await Promise.all([finish(), finish()])
    await desktopOnboarding(db, ownerId, { reopen: true }, false)
    await save({ dismissed: true, exampleLocale: 'en-US' })
    const projects = await db.selectFrom('projects').selectAll().execute()
    expect(projects).toMatchObject([{ name, status: 'active', priority: 'medium', progress: 11, deadline: null }])
    const project = projects[0]!
    const stages = JSON.parse(String(project.stages_json))
    expect(stages).toHaveLength(3)
    expect(stages.flatMap((s: { todos: {done:boolean}[] }) => s.todos.map(t => t.done))).toEqual([true, ...Array(8).fill(false)])
    const events = await db.selectFrom('calendar_events').selectAll().execute()
    expect(events).toMatchObject([{ title, date: project.start_date, project_id: project.id, time: null, end_time: null }])
    expect(await db.selectFrom('scheduled_tasks').select('id').execute()).toEqual([])
    const rows = await notes()
    expect(rows).toMatchObject([{ title: welcome, color: 'project:sage' }, { color: 'project:amber' }])
    for (const note of rows) expect(note.contentMd).toContain(`[[project:${project.id}|${name}]]`)
    expect(rows[1]!.contentMd).toContain(`[[event:${events[0]!.id}|${title}]]`)
  } finally { await close() }
})

it('旧库与已导入的资料库不自动创建，生产端拒绝手动操作', async () => {
  const { db, save, notes, close } = await library()
  try {
    await save({ dismissed: true, exampleLocale: 'zh-CN' })
    await expect(save({ exampleAction: 'seed', exampleLocale: 'zh-CN' })).rejects.toThrow()
    await markNewDesktopLibrary(db)
    await db.transaction().execute(skipPendingExamples)
    await save({ dismissed: true, exampleLocale: 'zh-CN' })
    expect(await notes()).toEqual([])
  } finally { await close() }
})

it('笔记写入失败回滚全部，重试按用户时区跨日', async () => {
  const { db, save, close, ownerId } = await library()
  try {
    await markNewDesktopLibrary(db)
    await sql`CREATE TRIGGER fail_note BEFORE INSERT ON mind_nodes BEGIN SELECT RAISE(ABORT,'stop'); END`.execute(db)
    await expect(save({ dismissed: true, exampleLocale: 'zh-CN' })).rejects.toThrow('stop')
    expect(await db.selectFrom('projects').select('id').execute()).toEqual([])
    expect(await db.selectFrom('calendar_events').select('id').execute()).toEqual([])
    await sql`DROP TRIGGER fail_note`.execute(db)
    await db.transaction().execute(tx => desktopExamples(tx, ownerId, 'auto', 'ja-JP', 'Asia/Tokyo', new Date('2026-12-31T16:00:00Z')))
    expect(await db.selectFrom('calendar_events').select('date').execute()).toEqual([{ date: '2027-01-01' }])
  } finally { await close() }
})

it('开发清理保留已编辑笔记和新增的日程，清理后允许重新播种', async () => {
  const { db, save, notes, close } = await library()
  try {
    const seed = () => save({ exampleAction: 'seed', exampleLocale: 'zh-CN' }, true)
    await seed()
    await seed()
    expect(await notes()).toHaveLength(2)
    await db.updateTable('mind_nodes').set({ version: 2, title: '保留' }).where('id', '=', (await notes())[0]!.id).execute()
    const { id, ...event } = await db.selectFrom('calendar_events').selectAll().executeTakeFirstOrThrow()
    await db.insertInto('calendar_events').values({ ...event, title: '保留' }).execute()
    await save({ exampleAction: 'clear' }, true)
    expect(await notes()).toMatchObject([{ title: '保留' }])
    expect(await db.selectFrom('projects').select('deleted_at').execute()).toEqual([{ deleted_at: null }])
    expect(await db.selectFrom('calendar_events').select('title').where('deleted_at', 'is', null).execute()).toEqual([{ title: '保留' }])
    await seed()
    expect(await notes()).toHaveLength(3)
  } finally { await close() }
})
