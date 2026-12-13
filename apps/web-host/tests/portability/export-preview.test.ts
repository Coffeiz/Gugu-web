import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { createPostgresRuntime } from '@gugu/core/data'
import { createDataExportPreviewReader } from '@gugu/core/data-portability/export-preview'
import { seedPreview } from '../helpers/portable-preview.js'

const url = process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('导出预览按用户统计引用的附件和记忆，过滤未用草稿及跨用户来源，跨页不丢记录', { skip: !url && '需要隔离 PG' }, async () => {
  const schema = `export_preview_${randomUUID().replaceAll('-', '')}`
  const owner = randomUUID(), other = randomUUID()
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: `-c search_path=${schema}` })
  const runtime = await createPostgresRuntime({ url: url!, schema })
  try {
    const message = await seedPreview(pool, owner, other)
    const read = createDataExportPreviewReader(runtime.db)
    const preview = await read(owner)
    assert.equal(preview.format_version, '1.0')
    assert.deepEqual(preview.categories.conversations, { records: 4, bytes: 3 })
    assert.equal(preview.categories.drafts.bytes, 5)
    assert.equal(preview.categories.drafts.bytes + preview.categories.conversations.bytes, 8)
    assert.equal(preview.categories.account.records, 1)
    assert.equal(preview.categories.archive_docs.records, 0)
    assert.equal(preview.categories.im_memory.records, 2)
    assert.equal((await read(other)).categories.im_memory.records, 0)
    assert.equal('files' in (await read(other)).categories, false)
    await assert.rejects(pool.query('UPDATE conversation_pending_queues SET items=$2::json WHERE user_id=$1',
      [owner, JSON.stringify('非数组')]), { code: '23514' })
    await pool.query("UPDATE conversation_pending_queues SET items='[]'::json WHERE user_id=$1", [owner])
    assert.deepEqual((await read(owner)).categories.conversations, { records: 3, bytes: 3 })
    await pool.query(`INSERT INTO chat_attachments(attach_id,user_id,storage_key,state,size)
      SELECT 'orphan-' || n,$1,'synthetic-' || n,'draft',999 FROM generate_series(1,510) n`, [owner])
    await pool.query("INSERT INTO chat_attachments(attach_id,user_id,storage_key,state,message_id,size) VALUES ('tail',$1,'tail','attached',$2,7)", [owner, message])
    assert.deepEqual((await read(owner)).categories.conversations, { records: 4, bytes: 10 })
    await pool.query(`INSERT INTO chat_attachments(attach_id,user_id,storage_key,state,message_id,size)
      VALUES ('quote',$1,'synthetic-sent','attached',$2,3)`, [owner, message])
    assert.deepEqual((await read(owner)).categories.conversations, { records: 5, bytes: 10 })
    for (const table of ['data_portable_identities', 'data_export_jobs']) {
      assert.equal((await pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n, 0)
    }
  } finally {
    await runtime.close()
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
