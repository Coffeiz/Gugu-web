import { test } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { initializeSqlite, openSqliteRuntime } from '../../src/data/sqlite.js'
import { createRuntimeUndoTransactionPort, createUndoStateMachine } from '../../src/undo/state-machine.js'
import { deleteDesktopProjectWithUndo } from '../../src/projects/desktop-delete-undo.js'
import { createDesktopProjectUndoAdapter } from '../../src/runtime/desktop-project-undo.js'
import { sql } from 'kysely'
import assert from 'node:assert/strict'
import SQLite from 'better-sqlite3'
import { runtimeOperationContract } from './runtime-operation.fixture.js'
import { contract } from './state-machine.fixture.js'

test('正式 SQLite Mind Undo 状态机和跨资源预览', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-undo-sqlite-')), path = join(dir, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try { await contract(runtime.db, 'sqlite', ownerId, createRuntimeUndoTransactionPort(runtime)); await runtimeOperationContract(runtime, ownerId) } finally { await runtime.close() }
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('正式 SQLite 独立进程并发认领只执行一次', async () => {
  const { fork } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const dir = await mkdtemp(join(tmpdir(), 'gugu-undo-race-')), path = join(dir, 'core.db')
  const children: ReturnType<typeof fork>[] = []
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path), db = runtime.db, key = ownerId.replaceAll('-', '')
    const stamp = '2026-01-01 00:00:00.000000'
    await db.insertInto('mind_nodes').values({ id: 1, user_id: key, kind: 'note', title: '并发', content_md: '', content_plain: '', color: null, ref_type: null, ref_id: null, ref_snapshot: null, origin: 'user', indexed_at: null, indexed_hash: null, version: 1, captured_at: stamp, created_at: stamp, updated_at: stamp, deleted_at: null }).execute()
    const snapshot = { kind: 'note', title: '并发', content_md: '', content_plain: '', color: null, captured_at: stamp, deleted_at: null }
    await db.insertInto('undo_operations').values({ id: 'race', user_id: key, undo_context_id: 'race', group_id: 'race', resource: 'mind', action: 'create', target_refs: '[1]', before_state: '{}', after_state: JSON.stringify({ items: { 'note:1': snapshot } }), base_versions: '{}', artifact_refs: '{}', actor_type: 'web', status: 'active', created_at: stamp, undone_at: null, expires_at: null, failure_code: null }).execute()
    await runtime.close()
    const next = (child: ReturnType<typeof fork>) => new Promise<any>((resolve, reject) => { child.once('message', resolve); child.once('error', reject); child.once('exit', code => { if (code) reject(new Error(`worker exit ${code}`)) }) })
    for (let i = 0; i < 2; i++) {
      const child = fork(fileURLToPath(new URL('./state-machine-worker.ts', import.meta.url)), [path], { execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
      children.push(child)
      assert.deepEqual(await next(child), { ready: true })
    }
    const locker = new SQLite(path)
    locker.exec('BEGIN IMMEDIATE')
    const started = children.map(next)
    for (const child of children) child.send('locked')
    assert.deepEqual(await Promise.all(started), [{ started: true }, { started: true }])
    let completed = 0
    const results = children.map(child => next(child).then(result => { completed++; return result }))
    await new Promise(resolve => setTimeout(resolve, 250))
    assert.equal(completed, 0)
    locker.exec('COMMIT')
    locker.close()
    assert.deepEqual((await Promise.all(results)).sort((a, b) => Number(a.idempotent) - Number(b.idempotent)), [{ idempotent: false, events: 1 }, { idempotent: true, events: 0 }])
  } finally {
    for (const child of children) if (child.connected) child.kill()
    await rm(dir, { recursive: true, force: true })
  }
})

test('正式 SQLite 写入失败回滚，通知失败发生在提交后且重试不重复通知', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-undo-failure-')), path = join(dir, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path), db = runtime.db, key = ownerId.replaceAll('-', '')
    try {
      const stamp = '2026-01-01 00:00:00.000000'
      await db.insertInto('mind_nodes').values({ id: 1, user_id: key, kind: 'note', title: '测试', content_md: '', content_plain: '', color: null, ref_type: null, ref_id: null, ref_snapshot: null, origin: 'user', indexed_at: null, indexed_hash: null, version: 1, captured_at: stamp, created_at: stamp, updated_at: stamp, deleted_at: null }).execute()
      const snapshot = { kind: 'note', title: '测试', content_md: '', content_plain: '', color: null, captured_at: stamp, deleted_at: null }
      await db.insertInto('undo_operations').values({ id: 'failure', user_id: key, undo_context_id: 'ctx', group_id: 'failure', resource: 'mind', action: 'create', target_refs: '[1]', before_state: '{}', after_state: JSON.stringify({ items: { 'note:1': snapshot } }), base_versions: '{}', artifact_refs: '{}', actor_type: 'web', status: 'active', created_at: stamp, undone_at: null, expires_at: null, failure_code: null }).execute()
      let notifications = 0
      const api = createUndoStateMachine(createRuntimeUndoTransactionPort(runtime), async () => { notifications++; throw new Error('通知失败') })
      await sql.raw("CREATE TRIGGER undo_test_failure BEFORE UPDATE ON undo_operations BEGIN SELECT RAISE(ABORT, '写入失败'); END").execute(db)
      await assert.rejects(api.apply(ownerId, 'ctx', 'failure', 'undo'), /写入失败/)
      assert.equal((await db.selectFrom('mind_nodes').selectAll().where('id', '=', 1).executeTakeFirstOrThrow()).deleted_at, null)
      assert.equal((await db.selectFrom('undo_operations').selectAll().where('id', '=', 'failure').executeTakeFirstOrThrow()).status, 'active')
      assert.equal(notifications, 0)
      await sql.raw('DROP TRIGGER undo_test_failure').execute(db)
      await assert.rejects(api.apply(ownerId, 'ctx', 'failure', 'undo'), /通知失败/)
      assert.ok((await db.selectFrom('mind_nodes').selectAll().where('id', '=', 1).executeTakeFirstOrThrow()).deleted_at)
      assert.equal((await db.selectFrom('undo_operations').selectAll().where('id', '=', 'failure').executeTakeFirstOrThrow()).status, 'undone')
      assert.equal(notifications, 1)
      assert.equal((await api.apply(ownerId, 'ctx', 'failure', 'undo')).idempotent, true)
      assert.equal(notifications, 1)
    } finally { await runtime.close() }
  } finally { await rm(dir, { recursive: true, force: true }) }
})


test('桌面项目删除写入撤销快照，撤销恢复项目与同批活动，冲突与目录失败都显式报错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-desktop-project-undo-')), path = join(dir, 'core.db')
  try {
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    const db = runtime.db, key = ownerId.replaceAll('-', '')
    const stamp = '2026-01-01 00:00:00.000000'
    const insertProject = (id: number) => db.insertInto('projects').values({
      id, user_id: key, name: `交付 ${id}`, summary: null, contact_name: null, contact_id: null, status: 'active',
      start_date: '2026-01-01', deadline: null, color: '#000000', progress: 0, stages_json: '[]', current_stage: null,
      priority: null, version: 1, archived: 0, done_at: null, created_at: stamp, updated_at: stamp, deleted_at: null,
      idempotency_key: null, idempotency_fingerprint: null,
    }).execute()
    const insertEvent = (id: number, projectId: number, deletedAt: string | null = null, version = 1) =>
      db.insertInto('calendar_events').values({
        id, user_id: key, title: `活动 ${id}`, date: '2026-01-01', time: null, end_time: null, type: 'meeting',
        contact_name: null, contact_id: null, project_id: projectId, description: null, version,
        created_at: stamp, deleted_at: deletedAt, idempotency_key: null, idempotency_fingerprint: null,
      }).execute()
    try {
      await insertProject(1)
      await insertEvent(1, 1)
      await insertEvent(2, 1)
      // 用户先单独删掉的活动不属于删除批次，撤销时不应被恢复。
      await insertEvent(3, 1, '2025-12-01 00:00:00.000000', 2)
      await insertProject(2)
      await insertEvent(4, 2)
      await insertProject(3)
      await insertEvent(5, 3)

      const remove = (id: number, contextId: string) => db.transaction().execute(tx =>
        deleteDesktopProjectWithUndo(tx, 'sqlite', { owner: key, ownerId, id, contextId }))
      await remove(1, 'ctx-1')
      const record = await db.selectFrom('undo_operations').selectAll().where('undo_context_id', '=', 'ctx-1').executeTakeFirstOrThrow()
      assert.equal(record.resource, 'projects')
      assert.equal(record.action, 'delete')
      assert.equal(record.status, 'active')

      const moves: Array<{ id: number; direction: string }> = []
      const directory = { move: async (project: { id: number }, direction: 'restore' | 'park') => { moves.push({ id: project.id, direction }) } }
      const machine = createUndoStateMachine(createRuntimeUndoTransactionPort(runtime), async () => {}, undefined,
        { projects: createDesktopProjectUndoAdapter({ directory }) })

      await machine.apply(ownerId, 'ctx-1', record.id, 'undo')
      assert.deepEqual(moves, [{ id: 1, direction: 'restore' }])
      const restored = await db.selectFrom('projects').selectAll().where('id', '=', 1).executeTakeFirstOrThrow()
      assert.equal(restored.deleted_at, null)
      assert.equal(Number(restored.version), 3)
      const restoredEvents = await db.selectFrom('calendar_events').selectAll().where('project_id', '=', 1).execute()
      assert.equal(restoredEvents.find(event => event.id === 1)?.deleted_at, null)
      assert.equal(restoredEvents.find(event => event.id === 2)?.deleted_at, null)
      assert.equal(restoredEvents.find(event => event.id === 3)?.deleted_at, '2025-12-01 00:00:00.000000')

      await machine.apply(ownerId, 'ctx-1', record.id, 'redo')
      assert.deepEqual(moves.at(-1), { id: 1, direction: 'park' })
      const redone = await db.selectFrom('projects').selectAll().where('id', '=', 1).executeTakeFirstOrThrow()
      assert.ok(redone.deleted_at)

      // 目标被其他操作改动后撤销必须报冲突。
      await remove(2, 'ctx-2')
      const second = await db.selectFrom('undo_operations').selectAll().where('undo_context_id', '=', 'ctx-2').executeTakeFirstOrThrow()
      await db.updateTable('projects').set({ version: 9 }).where('id', '=', 2).execute()
      await assert.rejects(machine.apply(ownerId, 'ctx-2', second.id, 'undo'), /无法安全撤销/)
      const conflicted = await db.selectFrom('projects').selectAll().where('id', '=', 2).executeTakeFirstOrThrow()
      assert.ok(conflicted.deleted_at)

      // 数据库写入失败时错误信息脱敏，不回显底层数据库细节，项目保持删除后的状态。
      await remove(3, 'ctx-3')
      const third = await db.selectFrom('undo_operations').selectAll().where('undo_context_id', '=', 'ctx-3').executeTakeFirstOrThrow()
      await sql.raw("CREATE TRIGGER block_project_restore BEFORE UPDATE ON projects WHEN NEW.deleted_at IS NULL BEGIN SELECT RAISE(ABORT, '合成写入失败'); END").execute(db)
      try {
        await assert.rejects(
          machine.apply(ownerId, 'ctx-3', third.id, 'undo'),
          (error: Error) => /项目撤销未生效/.test(error.message) && !error.message.includes('合成写入失败'),
        )
      } finally { await sql.raw('DROP TRIGGER block_project_restore').execute(db) }
      const untouched = await db.selectFrom('projects').selectAll().where('id', '=', 3).executeTakeFirstOrThrow()
      assert.ok(untouched.deleted_at)
      assert.equal(Number(untouched.version), 2)
      const retried = await machine.apply(ownerId, 'ctx-3', third.id, 'undo')
      assert.equal(retried.operation.status, 'undone')
      assert.equal(retried.idempotent, false)
      const retriedProject = await db.selectFrom('projects').selectAll().where('id', '=', 3).executeTakeFirstOrThrow()
      assert.equal(retriedProject.deleted_at, null)
      assert.equal(Number(retriedProject.version), 3)
    } finally { await runtime.close() }
  } finally { await rm(dir, { recursive: true, force: true }) }
})
