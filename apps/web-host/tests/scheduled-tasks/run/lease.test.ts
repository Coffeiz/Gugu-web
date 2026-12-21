import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Pool } from 'pg'
import { initializeTestDatabase } from '../../helpers/postgres.js'
import { createPostgresScheduledTaskLease } from '../../../src/modules/scheduled-tasks/run/lease.js'

const url = process.env.GUGU_WEBUI_TEST_DATABASE_URL
test('并发只授予一个持有者，过期不可续租，接管后旧持有者无法释放', { skip: !url }, async () => {
  const schema = 'lease_' + randomUUID().replaceAll('-', '')
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`)
    await initializeTestDatabase(pool)
    const lease = createPostgresScheduledTaskLease(pool)
    const results = await Promise.all(['a', 'b'].map(token => lease.acquire('1', token, 5000)))
    assert.equal(results.filter(Boolean).length, 1)
    const owner = results[0] ? 'a' : 'b'
    assert.ok(await lease.renew('1', owner, 60000))
    assert.ok((await pool.query("SELECT expires_at > now() + interval '30 seconds' AS extended FROM scheduled_task_leases")).rows[0].extended)
    await pool.query('UPDATE scheduled_task_leases SET expires_at = now()')
    assert.equal(await lease.isHeld('1'), false)
    assert.equal(await lease.renew('1', owner, 5000), false)
    assert.ok(await lease.acquire('1', 'new', 5000))
    await lease.release('1', owner)
    assert.equal(await lease.renew('1', owner, 5000), false)
    assert.ok(await lease.isHeld('1'))
    await lease.release('1', 'new')
    assert.equal(await lease.isHeld('1'), false)
  } finally {
    await pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await pool.end()
  }
})
