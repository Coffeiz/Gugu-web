import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { postgresMigrations, runPostgresMigrations, migratePostgres } from '../../../../packages/database/src/postgres/migrate.js'

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('0081 保留原工作区及关联，仅暂停依赖原停用工作区的任务，重复启动不再次暂停', { skip: !databaseUrl }, async () => {
  const schema = 'workspace_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: databaseUrl })
  const pool = new Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema })
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`)
    const index = postgresMigrations.findIndex(m => m.revision === '0081_workspace_lifecycle')
    assert.ok(index > 0)
    await runPostgresMigrations(pool, 'apply', postgresMigrations.slice(0, index))
    const owner = randomUUID()
    await pool.query("INSERT INTO users(id,username,email,hashed_password) VALUES ($1,'小北','test@example.org','')", [owner])
    await pool.query("INSERT INTO workspaces(user_id,name,enabled) VALUES ($1,'甲',false),($1,'乙',true)", [owner])
    await pool.query(`INSERT INTO scheduled_tasks(user_id,name,payload,cron,channels,enabled,created_at,updated_at,workspace_id)
      SELECT user_id,name,'','','',true,now(),now(),id FROM workspaces`)
    await migratePostgres(pool, 'apply')
    const rows = await pool.query(`SELECT w.name,t.enabled FROM workspaces w JOIN scheduled_tasks t ON t.workspace_id=w.id ORDER BY w.id`)
    assert.deepEqual(rows.rows, [{ name: '甲', enabled: false }, { name: '乙', enabled: true }])
    assert.ok(!('enabled' in (await pool.query('SELECT * FROM workspaces')).rows[0]))
    await pool.query('UPDATE scheduled_tasks SET enabled=true')
    assert.equal(await migratePostgres(pool, 'apply'), 'unchanged')
    assert.equal((await pool.query('SELECT * FROM scheduled_tasks WHERE enabled')).rowCount, 2)
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await admin.end()
  }
})
