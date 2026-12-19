import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { tmpdir } from 'node:os'
import { createApp } from '../../src/app.js'
import { createUserRepository } from '../../src/modules/auth/account/store.js'
import { createUserToken } from '../../src/modules/auth/session/token.js'
import { Pool } from 'pg'
import { migratePostgres } from '@gugu/database/postgres'
import { installEnterpriseProjectSync } from '@gugu/sync/postgres'
import { createPoolErrorTracker } from '../helpers/postgres-pool.js'

// 与桌面登录集成测试共用允许建库的隔离实例，绝不改动测试连接所在库的 public。
const databaseUrl = process.env.GUGU_DESKTOP_AUTH_TEST_DATABASE_URL

test('Web Host 联系人同步隔离账号并支持重复迁移，意外或损坏的触发器仍会阻止升级', {
  skip: !databaseUrl && '需要允许创建临时库的独立 PostgreSQL 测试实例',
}, async () => {
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  const database = `gugu_sync_check_${randomUUID().replaceAll('-', '')}`
  const url = new URL(databaseUrl!)
  url.pathname = `/${database}`
  const pool = new Pool({ connectionString: url.toString() })
  const tracker = createPoolErrorTracker()
  tracker.track(admin)
  tracker.track(pool)
  const incompatible = { code: 'incompatible', revision: '0000_baseline' }
  let failure: unknown
  try {
    await admin.query(`CREATE DATABASE "${database}"`)
    try {
      assert.equal(await migratePostgres(pool, 'apply'), 'applied')
      const owner = randomUUID(), other = randomUUID()
      for (const id of [owner, other]) await pool.query(
        "INSERT INTO users(id,username,email,hashed_password) VALUES ($1,$2,$3,'test')", [id, id, id + '@example.test'])
      await pool.query("INSERT INTO clients(user_id,name,notes,created_at) VALUES ($1,'小北','',now())", [owner])
      await installEnterpriseProjectSync(pool)
      assert.equal(await migratePostgres(pool, 'check'), 'applied')
      assert.equal(await migratePostgres(pool, 'apply'), 'unchanged')
      await installEnterpriseProjectSync(pool)
      assert.equal(await migratePostgres(pool, 'check'), 'applied')

      await verifyContacts(pool, owner, other)
      await pool.query('ALTER TABLE public.clients DISABLE TRIGGER capture_sync_contacts')
      await assert.rejects(migratePostgres(pool, 'check'), incompatible)
      await pool.query('ALTER TABLE public.clients ENABLE TRIGGER capture_sync_contacts')
      await pool.query('ALTER TABLE public.projects DISABLE TRIGGER capture_project_sync')
      await assert.rejects(migratePostgres(pool, 'check'), incompatible)
      await assert.rejects(migratePostgres(pool, 'apply'), incompatible)
      await pool.query('ALTER TABLE public.projects ENABLE TRIGGER capture_project_sync')

      await pool.query(`CREATE TRIGGER unexpected_sync BEFORE DELETE ON public.projects
        FOR EACH STATEMENT EXECUTE FUNCTION gugu_sync.lock_project_writes()`)
      await assert.rejects(migratePostgres(pool, 'check'), incompatible)
      await pool.query('DROP TRIGGER unexpected_sync ON public.projects')
      assert.equal(await migratePostgres(pool, 'check'), 'applied')

      await pool.query('DROP TRIGGER sync_notice_read ON public.notification_reads')
      await assert.rejects(migratePostgres(pool, 'check'), incompatible)
      await pool.query(`CREATE TRIGGER sync_notice_read AFTER INSERT OR DELETE ON public.notification_reads
        FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('target')`)
      await assert.rejects(migratePostgres(pool, 'check'), incompatible)
    } catch (error) {
      failure = error
    } finally {
      tracker.beginCleanup()
      try {
        await pool.end()
        await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
      } catch (error) {
        tracker.recordCleanupFailure(error)
      }
    }
  } finally {
    tracker.beginCleanup()
    try {
      await admin.end()
    } catch (error) {
      tracker.recordCleanupFailure(error)
    }
    await tracker.finish(failure)
  }
})

// 复用隔离库，验证旧数据补录、原生写入和设备写入在同一条流水上。
async function verifyContacts(pool: Pool, owner: string, other: string) {
  const secret = randomUUID() + randomUUID()
  const refreshed: string[] = []
  const app = createApp({
    appName: '联系人同步测试', async isReady() { return true },
    userAuth: { secret, ...createUserRepository(pool), async isSessionRevoked() { return false },
      async revokeUserSessions() {}, async publishAuthStateChanged() {} },
    enterpriseProjectSync: { pool, storageRoot: tmpdir(), async publish(id, resource) { if (resource === 'clients') refreshed.push(id) } },
  })
  const headers = (id: string, device = true) => ({
    authorization: 'Bearer ' + createUserToken(id, 1, secret, Date.now(), 60, device ? randomUUID() : undefined),
  })
  const get = (path: string, id = owner, device = true) =>
    app.inject({ url: '/api/v1/sync/contacts/' + path, headers: headers(id, device) })
  const push = (payload: Record<string, unknown>, id = owner, device = true) =>
    app.inject({ method: 'POST', url: '/api/v1/sync/contacts/push', headers: headers(id, device), payload })
  try {
    assert.equal((await app.inject({ url: '/api/v1/auth/capabilities' })).json().sync.contacts, true)
    assert.equal((await get('pull', owner, false)).statusCode, 403)
    assert.equal((await get('pull?cursor=-1')).statusCode, 422)
    assert.deepEqual((await get('pull', other)).json().changes, [])
    const initial = (await get('pull')).json()
    assert.equal(initial.changes.length, 1)
    const [original] = initial.changes
    assert.equal(original.data.name, '小北')
    assert.equal(original.record_id, undefined)
    assert.equal(original.owner_id, undefined)
    assert.equal(original.cursor, (await get('head')).json().cursor)
    await pool.query(`INSERT INTO calendar_events(user_id,title,date,type,contact_id,contact_name,version,created_at)
      SELECT user_id,'测试日程','2026-01-01','event',id,name,1,now() FROM clients WHERE user_id=$1`, [owner])
    const linked = async () => (await pool.query('SELECT contact_name,contact_id FROM calendar_events WHERE user_id=$1', [owner])).rows[0]
    const data = { name: '示例', email: null, address: '示例地址', notes: '备注', phone: '123' }
    const mutation = { kind: 'contact', sync_id: original.sync_id, base_version: 1,
      operated_at: new Date().toISOString(), mutation_id: randomUUID(), data }
    assert.equal((await push(mutation, owner, false)).statusCode, 403)
    assert.equal((await push({ ...mutation, data: { ...data, user_id: other } })).statusCode, 422)
    assert.equal((await push(mutation, other)).json().results[0].current, null)
    assert.equal((await push(mutation)).json().results[0].version, 2)
    assert.equal((await push(mutation)).json().results[0].replayed, true)
    assert.deepEqual(refreshed, [owner])
    assert.equal((await push({ ...mutation, data: null })).json().results[0].status, 'invalid')
    assert.equal((await linked()).contact_name, data.name)
    const changed = (await get('pull?cursor=' + initial.next_cursor)).json()
    assert.deepEqual(changed.changes[0].data, data)
    await pool.query("UPDATE clients SET phone=NULL WHERE user_id=$1", [owner])
    const stale = (await push({ ...mutation, base_version: 2, mutation_id: randomUUID() })).json().results[0]
    assert.equal(stale.status, 'conflict')
    assert.equal(stale.current.data.phone, null)
    const remove = { ...mutation, data: null, base_version: 3, mutation_id: randomUUID() }
    assert.equal((await push(remove)).json().results[0].version, 4)
    assert.equal((await get('pull?cursor=' + changed.next_cursor)).json().changes[0].data, null)
    assert.equal((await pool.query('SELECT id FROM clients WHERE user_id=$1', [owner])).rowCount, 0)
    assert.deepEqual(await linked(), { contact_id: null, contact_name: null })
    const create = { ...mutation, base_version: 0, sync_id: randomUUID(), mutation_id: randomUUID() }
    assert.equal((await push(create)).json().results[0].sync_id, create.sync_id)
    assert.equal((await get('pull')).json().has_more, true)
    const concurrent = await Promise.all(['甲', '乙'].map(notes =>
      push({ ...create, mutation_id: randomUUID(), base_version: 1, data: { ...data, notes } })))
    assert.deepEqual(concurrent.map(reply => reply.json().results[0].status).sort(), ['applied', 'conflict'])
    const legacy = await app.inject({ url: '/api/v1/sync/workspace/pull?cursor=0', headers: headers(owner) })
    assert.equal(legacy.statusCode, 200)
    assert.deepEqual(legacy.json().changes.map((item: { kind: string }) => item.kind), ['calendar'])
    assert.equal(legacy.json().changes[0].data.contact_name, null)
    const beforeDelete = (await get('head')).json().cursor
    await pool.query('DELETE FROM clients WHERE user_id=$1', [owner])
    assert.equal((await get('pull?cursor=' + beforeDelete)).json().changes[0].data, null)
    assert.deepEqual((await get('pull', other)).json().changes, [])
  } finally { await app.close() }
}
