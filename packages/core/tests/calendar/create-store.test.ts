import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Kysely, PostgresDialect, SqliteDialect, sql } from 'kysely'
import SQLite from 'better-sqlite3'
import { Pool } from 'pg'
import { describe, expect, it } from 'vitest'
import { createCalendarEvent } from '../../src/calendar/application/event-create.js'
import { importCalendarFile } from '../../src/calendar/application/ics-import.js'
import { createBorrowedCalendarCreateStore, createKyselyCalendarCreateStore } from '../../src/calendar/create-store.js'
import { tablesSql } from '../../src/data/schema.js'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { dataContext } from '../../src/contracts/index.js'

it('ICS 预览不写入，确认后生成普通活动，重复导入按所有者去重', async () => {
  const db = new Kysely({ dialect: new SqliteDialect({ database: new SQLite(':memory:') }) })
  try {
    const schema = tablesSql('sqlite')
    for (const statement of [schema.projects, schema.calendarEvents, schema.ragJobs]) await sql.raw(statement).execute(db)
    const owner = randomUUID(), other = randomUUID()
    const store = createKyselyCalendarCreateStore(db, 'sqlite', async () => {})
    const source = [
      'BEGIN:VCALENDAR', 'VERSION:2.0',
      'BEGIN:VEVENT', 'UID:synthetic-timed',
      'DTSTART:20261120T160000Z', 'DTEND:20261120T170000Z',
      'RRULE:FREQ=DAILY;COUNT=2', 'SUMMARY:测试活动', 'LOCATION:测试地点', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:synthetic-all-day', 'DTSTART;VALUE=DATE:20261124',
      'DTEND;VALUE=DATE:20261126', 'SUMMARY:测试全天活动', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const input = { source, timeZone: 'Asia/Hong_Kong', preview: true }
    const rows = () => sql`SELECT date,time,end_time,description FROM calendar_events ORDER BY date`.execute(db).then(result => result.rows)
    expect(await importCalendarFile(store, owner, input)).toEqual({
      count: 4, from: '2026-11-21', to: '2026-11-25', imported: 0, skipped: 0,
    })
    expect(await rows()).toEqual([])
    const commit = { ...input, preview: false }
    expect(await importCalendarFile(store, owner, commit)).toMatchObject({ imported: 4, skipped: 0 })
    expect(await importCalendarFile(store, owner, commit)).toMatchObject({ imported: 0, skipped: 4 })
    expect(await rows()).toEqual([
      { date: '2026-11-21', time: '00:00', end_time: '01:00', description: '地点：测试地点' },
      { date: '2026-11-22', time: '00:00', end_time: '01:00', description: '地点：测试地点' },
      { date: '2026-11-24', time: null, end_time: null, description: null },
      { date: '2026-11-25', time: null, end_time: null, description: null },
    ])
    expect(await importCalendarFile(store, other, commit)).toMatchObject({ imported: 4 })
    expect(await rows()).toHaveLength(8)
  } finally {
    await db.destroy()
  }
})

it('借用正式 SQLite 事务使活动、索引、撤销和操作收据原子提交', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'gugu-calendar-receipt-')), path = join(folder, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try {
      const input = { title: '合成活动', date: '2026-11-15' }, context = dataContext(ownerId), operationId = randomUUID()
      const run = (id: string, fail: boolean) => runtime.operationWithTransaction(context, id, 'calendar.create', input, async tx => {
        const result = await createCalendarEvent(createBorrowedCalendarCreateStore(tx, 'sqlite'), { ownerId, input, undoContextId: 'tab' })
        if (fail) throw new Error('合成回滚')
        return result
      })
      await expect(run(randomUUID(), true)).rejects.toThrow('合成回滚')
      for (const table of ['calendar_events', 'rag_index_jobs', 'undo_operations', 'core_operation_receipts'])
        expect((await sql.raw(`SELECT * FROM ${table}`).execute(runtime.db)).rows).toHaveLength(0)
      const first = await run(operationId, false), replay = await run(operationId, false)
      expect(first.replayed).toBe(false); expect(replay.replayed).toBe(true); expect(replay.result).toEqual(first.result)
      for (const table of ['calendar_events', 'rag_index_jobs', 'undo_operations', 'core_operation_receipts'])
        expect((await sql.raw(`SELECT * FROM ${table}`).execute(runtime.db)).rows).toHaveLength(1)
    } finally { await runtime.close() }
  } finally { await rm(folder, { recursive: true, force: true }) }
})

const pgUrl = process.env.GUGU_CORE_TEST_POSTGRES_URL
describe.each(['sqlite', 'postgres'] as const)('日历创建事务 %s', (backend) => {
  it.skipIf(backend === 'postgres' && !pgUrl)('保持 owner、幂等、Undo、索引和失败回滚', async () => {
    const schema = `calendar_${randomUUID().replaceAll('-', '')}`
    const admin = backend === 'postgres' ? new Pool({ connectionString: pgUrl }) : undefined
    if (admin) await admin.query(`CREATE SCHEMA "${schema}"`)
    const db = backend === 'postgres'
      ? new Kysely<{}>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: pgUrl, options: `-c search_path=${schema}` }) }) })
      : new Kysely<{}>({ dialect: new SqliteDialect({ database: new SQLite(':memory:') }) })
    try {
      const schemaSql = tablesSql(backend)
      for (const statement of [schemaSql.projects, schemaSql.undo, schemaSql.calendarEvents, schemaSql.ragJobs])
        await sql.raw(statement).execute(db)
      const owner = randomUUID(), other = randomUUID()
      const storedOwner = backend === 'sqlite' ? owner.replaceAll('-', '') : owner
      await sql`INSERT INTO projects(id,user_id,name,status,color,progress,stages_json,version,archived,created_at,updated_at) VALUES(1,${storedOwner},'合成项目','active','',0,'[]',1,false,'2026-11-14 00:00:00.000000','2026-11-14 00:00:00.000000')`.execute(db)
      let events = 0
      const store = createKyselyCalendarCreateStore(db, backend, async () => { events++ }, () => '2026-11-14T12:34:56.123Z')
      const input = { title: '合成活动', date: '2026-11-14', projectId: 1 }
      const first = await createCalendarEvent(store, { ownerId: owner, input, idempotencyKey: 'key', undoContextId: 'tab' })
      const repeated = await createCalendarEvent(store, { ownerId: owner, input, idempotencyKey: 'key', undoContextId: 'tab' })
      expect(first.created).toBe(true)
      if (backend === 'sqlite') {
        const times = (await sql<{ event_time: string; next_attempt_at: string; created_at: string; updated_at: string }>`
          SELECT e.created_at AS event_time, j.next_attempt_at, j.created_at, j.updated_at
          FROM calendar_events e CROSS JOIN rag_index_jobs j
        `.execute(db)).rows[0]!
        expect(Object.values(times)).toEqual(Array(4).fill('2026-11-14 12:34:56.123000'))
      }
      expect(repeated.created).toBe(false)
      await expect(createCalendarEvent(store, { ownerId: other, input })).rejects.toMatchObject({ statusCode: 400 })
      await expect(createCalendarEvent(store, { ownerId: owner, input: { ...input, title: '不同' }, idempotencyKey: 'key' })).rejects.toMatchObject({ statusCode: 409 })
      await createCalendarEvent(store, { ownerId: owner, input: { title: '第二项', date: '2026-11-15' }, undoContextId: 'tab' })
      const jobs = await sql<{ generation: number; pending_source_ids: unknown }>`SELECT generation,pending_source_ids FROM rag_index_jobs`.execute(db)
      expect(Number(jobs.rows[0]!.generation)).toBe(2)
      const pending = jobs.rows[0]!.pending_source_ids
      expect(typeof pending === 'string' ? JSON.parse(pending) : pending).toEqual([String(first.event.id), String(first.event.id + 1)])
      expect((await sql`SELECT id FROM undo_operations`.execute(db)).rows).toHaveLength(2)
      expect(events).toBe(2)
      const concurrent = await Promise.all([1, 2].map(() => createCalendarEvent(store, {
        ownerId: owner, input: { title: '并发活动', date: '2026-11-16' }, idempotencyKey: 'concurrent', undoContextId: 'tab',
      })))
      expect(concurrent.map(result => result.created).sort()).toEqual([false, true])
      expect(concurrent[0]!.event.id).toBe(concurrent[1]!.event.id)
      expect(events).toBe(3)
      const distinct = await Promise.all(['并发甲', '并发乙'].map(title => createCalendarEvent(store, {
        ownerId: owner, input: { title, date: '2026-11-17' }, undoContextId: 'tab',
      })))
      const merged = (await sql<{ generation: number; pending_source_ids: unknown }>`SELECT generation,pending_source_ids FROM rag_index_jobs`.execute(db)).rows[0]!
      const mergedIds = typeof merged.pending_source_ids === 'string' ? JSON.parse(merged.pending_source_ids) : merged.pending_source_ids
      expect(Number(merged.generation)).toBe(5)
      expect(new Set(mergedIds as string[])).toEqual(new Set([String(first.event.id), String(first.event.id + 1), String(concurrent[0]!.event.id), ...distinct.map(result => String(result.event.id))]))
      expect(events).toBe(5)
      await sql`DROP TABLE undo_operations`.execute(db)
      await expect(createCalendarEvent(store, { ownerId: owner, input, undoContextId: 'tab' })).rejects.toThrow()
      expect((await sql`SELECT id FROM calendar_events`.execute(db)).rows).toHaveLength(5)
    } finally {
      await db.destroy()
      if (admin) { await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
    }
  })
})
