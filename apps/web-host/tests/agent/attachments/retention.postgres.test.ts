import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { createSessionHistoryMaintenance } from '@gugu/core/agent-sessions'
import { createSessionAttachmentCleanup } from '../../../src/modules/agent/attachments/retention.js'
import { createImProductionFixture } from '../../im/gateway/production.fixtures.js'

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL ?? process.env.GUGU_IM_GATEWAY_TEST_DATABASE_URL

test('普通会话裁剪与附件回收同事务，磁盘失败可在重启后补偿，保留重新引用的文件', {
  skip: !databaseUrl && '需要隔离 PostgreSQL',
}, async () => {
  const f = await createImProductionFixture({ databaseUrl })
  const { pool, ownerId, core, storageRoot } = f
  try {
    const session = await f.insert('agent_sessions', { user_id: ownerId, title: '合成会话', source: 'web',
      last_message_seq: 2003, execution_state: 'idle', pending_message_count: 0 })
    const { rows } = await pool.query<{ id: number }>(`INSERT INTO agent_messages(session_id,message_seq,role,content)
      SELECT $1,n,'user','合成内容' FROM generate_series(1,2002) n RETURNING id`, [session.id])
    await f.insert('agent_messages', { session_id: session.id, message_seq: 2003, role: 'summary', content: '摘要', covers_until_seq: 3 })
    const orphan = `${ownerId}/.chat_attachments/expired.bin`
    const reused = `${ownerId}/.chat_attachments/reused.bin`
    const attach = (at: number, key: string) => f.insert('chat_attachments', {
      user_id: ownerId, attach_id: randomUUID(), message_id: rows[at]!.id, storage_key: key, state: 'attached',
    })
    await mkdir(dirname(join(storageRoot, orphan)), { recursive: true })
    for (const key of [orphan, reused]) await writeFile(join(storageRoot, key), '合成内容')
    await attach(0, orphan)
    await attach(1, orphan)
    await attach(2, reused)
    const queued = async () => (await pool.query('SELECT storage_key,attempts FROM gugu_im_history_retention_storage ORDER BY storage_key')).rows

    // 登记失败后，删除的消息和引用也必须回滚。
    const cleanup = createSessionAttachmentCleanup(pool, storageRoot)
    const rollback = createSessionHistoryMaintenance(core.db, 'postgres', {
      ...cleanup, async stage(...args) {
        await cleanup.stage(...args)
        throw new Error('合成回滚')
      },
    })
    await assert.rejects(rollback.trim(ownerId, session.id), /合成回滚/)
    assert.equal((await pool.query('SELECT 1 FROM chat_attachments WHERE user_id=$1', [ownerId])).rowCount, 3)
    assert.deepEqual(await queued(), [])

    // 用一个普通文件充当存储根目录，可靠地模拟文件系统暂不可用。
    const badRoot = join(f.root, 'unavailable')
    await writeFile(badRoot, '')
    await createSessionHistoryMaintenance(core.db, 'postgres', createSessionAttachmentCleanup(pool, badRoot))
      .trim(ownerId, session.id)
    assert.equal((await pool.query('SELECT 1 FROM chat_attachments WHERE user_id=$1', [ownerId])).rowCount, 0)
    assert.deepEqual(await queued(), [orphan, reused].map(storage_key => ({ storage_key, attempts: 1 })))
    await attach(3, reused)
    await pool.query('UPDATE gugu_im_history_retention_storage SET next_attempt_at=clock_timestamp()')
    // 没有新会话需要裁剪，也必须能独立推进回收。
    await pool.query('UPDATE agent_sessions SET last_message_seq=2000 WHERE id=$1', [session.id])
    await createSessionHistoryMaintenance(core.db, 'postgres', cleanup).sweep()
    assert.equal(await readFile(join(storageRoot, reused), 'utf8'), '合成内容')
    if (process.platform === 'linux') {
      await assert.rejects(readFile(join(storageRoot, orphan)), { code: 'ENOENT' })
      assert.deepEqual(await queued(), [])
    } else {
      // 物理回收需要 Linux 目录锚定，其他环境必须保留失败任务。
      assert.deepEqual(await queued(), [{ storage_key: orphan, attempts: 2 }])
    }
  } finally { await f.close() }
})
