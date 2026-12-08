import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { migratePostgres } from '../../../../packages/database/src/postgres/migrate.js'

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('旧 ID/目录表不再自动兼容，拒绝迁移时保留正文路径和配额', {
  skip: !databaseUrl && '需要隔离 PostgreSQL',
}, async () => {
  const schema = `gugu_legacy_paths_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 2 })
  try {
    await pool.query(`CREATE TABLE users(id uuid PRIMARY KEY, storage_limit_bytes bigint);
      CREATE TABLE folders(id integer PRIMARY KEY,user_id uuid,name text);
      CREATE TABLE files(id integer PRIMARY KEY,user_id uuid,folder_id integer,storage_key text,deleted_at timestamptz)`)
    const owner = randomUUID()
    await pool.query('INSERT INTO users VALUES($1,123456)', [owner])
    await pool.query("INSERT INTO folders VALUES(1,$1,'legacy')", [owner])
    await pool.query("INSERT INTO files VALUES(1,$1,1,$2,NULL),(2,$1,1,$3,CURRENT_TIMESTAMP)",
      [owner, `${owner}/personal/legacy.md`, `${owner}/trash/deleted.md`])
    const before = (await pool.query('SELECT * FROM files ORDER BY id')).rows
    await assert.rejects(migratePostgres(pool, 'check'), /不兼容/)
    await assert.rejects(migratePostgres(pool, 'apply'), /不兼容/)
    assert.deepEqual((await pool.query('SELECT * FROM files ORDER BY id')).rows, before)
    assert.equal((await pool.query('SELECT storage_limit_bytes::text AS quota FROM users')).rows[0].quota, '123456')
  } finally {
    await pool.end(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end()
  }
})

test('完整 PostgreSQL 迁移链可复查且文件表只保留路径', {
  skip: !databaseUrl && '设置 GUGU_WEBUI_TEST_DATABASE_URL 后运行完整隔离 PostgreSQL 迁移回归',
}, async () => {
  const schema = `gugu_file_path_catalog_${randomUUID().replaceAll('-', '')}`
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema}`, max: 2 })

  try {
    assert.equal(await migratePostgres(pool, 'apply'), 'applied')
    assert.equal(await migratePostgres(pool, 'check'), 'applied')
    const fields = await pool.query<{ table_name: string; column_name: string }>(
      `SELECT table_name,column_name FROM information_schema.columns
       WHERE table_schema=$1 AND table_name IN ('files','workspaces','users')`, [schema],
    )
    const present = new Set(fields.rows.map(field => `${field.table_name}.${field.column_name}`))
    for (const field of ['files.id', 'files.folder_id', 'files.storage_key', 'workspaces.folder_id'])
      assert.equal(present.has(field), false, field)
    for (const field of ['files.path', 'users.storage_limit_bytes']) assert.equal(present.has(field), true, field)
    assert.equal((await pool.query(`SELECT to_regclass($1) AS name`, [`${schema}.folders`])).rows[0]?.name, null)
    for (const table of ['storage_quota_ledgers', 'storage_quota_events'])
      assert.equal((await pool.query(`SELECT to_regclass($1) AS name`, [`${schema}.${table}`])).rows[0]?.name, table, table)
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
