import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { migratePostgres } from '@gugu/database/postgres'
import { installEnterpriseProjectSync } from '@gugu/sync/postgres'

// 与桌面登录集成测试共用允许建库的隔离实例，绝不改动测试连接所在库的 public。
const databaseUrl = process.env.GUGU_DESKTOP_AUTH_TEST_DATABASE_URL

test('Web Host 安装同步后可重复迁移，意外或损坏的触发器仍会阻止升级', {
  skip: !databaseUrl && '需要允许创建临时库的独立 PostgreSQL 测试实例',
}, async () => {
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  const database = `gugu_sync_check_${randomUUID().replaceAll('-', '')}`
  const url = new URL(databaseUrl!)
  url.pathname = `/${database}`
  const pool = new Pool({ connectionString: url.toString() })
  const incompatible = { code: 'incompatible', revision: '0000_baseline' }
  try {
    await admin.query(`CREATE DATABASE "${database}"`)
    try {
      assert.equal(await migratePostgres(pool, 'apply'), 'applied')
      await installEnterpriseProjectSync(pool)
      assert.equal(await migratePostgres(pool, 'check'), 'applied')
      assert.equal(await migratePostgres(pool, 'apply'), 'unchanged')
      await installEnterpriseProjectSync(pool)
      assert.equal(await migratePostgres(pool, 'check'), 'applied')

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
    } finally {
      await pool.end()
      await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
    }
  } finally {
    await admin.end()
  }
})
