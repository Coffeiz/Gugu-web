import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'vitest'
import { initializeSqlite, openSqliteRuntime } from '../../../src/data/sqlite.js'
import { checkRetention } from './retention.contract.js'

test('SQLite 结算裁剪和补扫保护待处理会话、其他账号及置顶消息', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'gugu-retention-'))
  try {
    const path = join(folder, 'core.db')
    await initializeSqlite(path)
    const { runtime, ownerId } = await openSqliteRuntime(path)
    try { await checkRetention(runtime, ownerId) } finally { await runtime.close() }
  } finally { await rm(folder, { recursive: true, force: true }) }
})
