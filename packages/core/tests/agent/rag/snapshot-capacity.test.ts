import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sql } from 'kysely'
import { expect, it } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../../src/data/sqlite.js'
import { createSqlRagPersistentIndexReader } from '../../../src/agent/rag/persistent-index.js'

it.each([true, false])('SQLite 索引超过缓存上限后下一轮能读到新文档（后台刷新 %s）', async background => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-rag-capacity-'))
  const path = join(directory, 'core.db')
  await initializeSqlite(path)
  const { runtime, ownerId } = await openSqliteRuntime(path)
  try {
    const owner = ownerId.replaceAll('-', '')
    const reader = createSqlRagPersistentIndexReader(runtime.db, 'sqlite', { cacheSqliteOwner: true })
    const read = (staleWhileRevalidate: boolean) => reader.snapshotForScope(
      ownerId, { scope_type: 'owner' }, undefined, undefined, { staleWhileRevalidate },
    )
    await sql`INSERT INTO knowledge_index_entries(owner_user_id,source_type,source_id,document_id,document_version,content,content_hash)
      VALUES (${owner},'project','base','base','v1','初始内容','base')`.execute(runtime.db)
    expect((await read(true)).documents).toHaveLength(1)
    await sql`INSERT INTO knowledge_index_entries(owner_user_id,source_type,source_id,document_id,document_version,content,content_hash)
      WITH RECURSIVE series(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM series WHERE n<50000)
      SELECT ${owner},'project',n,n,'v1','新增内容',n FROM series`.execute(runtime.db)
    expect((await read(background)).documents.length).toBe(background ? 1 : 50_001)
    // 只走自动召回，避免显式强制读库掩盖旧快照被永久复用。
    await expect.poll(async () => (await read(true)).documents.length, { timeout: 15_000 }).toBe(50_001)
  } finally {
    await runtime.close()
    await rm(directory, { recursive: true, force: true })
  }
})
