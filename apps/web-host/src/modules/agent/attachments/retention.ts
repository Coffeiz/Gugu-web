import type { SessionAttachmentCleanup } from '@gugu/core/agent-sessions'
import type { Database } from '@gugu/core/data'
import { sql, type Kysely } from 'kysely'
import type { Pool } from 'pg'
import { isOwnedFilePath, normalizeFileOwnerId } from '../../files/store.js'
import { createPostgresChatAttachmentDraftDeletePorts } from './persistence.js'

interface CleanupRow {
  user_id: string
  storage_key: string
  generation: string
}

function validateKey(owner: string, key: string) {
  if (typeof key !== 'string' || key.length > 4096 || !isOwnedFilePath(owner, key)
    || /[\\\u0000-\u001f]/u.test(key) || key.split('/').some(part => !part || part === '.' || part === '..'))
    throw new Error('附件回收路径无效')
}

/** 普通会话与即时通讯共用已有存储队列。重复登记提升代数，防止旧任务误确认新工作。 */
export async function enqueueAttachmentCleanup(db: Kysely<Database>, rawOwner: string, storageKeys: readonly string[]) {
  const owner = normalizeFileOwnerId(rawOwner)
  const keys = [...new Set(storageKeys)].sort()
  for (const key of keys) validateKey(owner, key)
  const queued: CleanupRow[] = []
  for (let offset = 0; offset < keys.length; offset += 500) {
    const batch = keys.slice(offset, offset + 500)
    const result = await sql<CleanupRow>`INSERT INTO gugu_im_history_retention_storage(user_id,storage_key)
      SELECT ${owner}::uuid,unnest(${batch}::text[])
      ON CONFLICT(user_id,storage_key) DO UPDATE SET generation=gugu_im_history_retention_storage.generation+1,
        next_attempt_at=clock_timestamp()
      RETURNING user_id,storage_key,generation::text`.execute(db)
    queued.push(...result.rows)
  }
  return queued
}

interface CleanupOptions {
  pool: Pick<Pool, 'query'>
  removeIfUnreferenced(owner: string, key: string): Promise<boolean>
  shouldStop(): boolean
  concurrency?: number
  deferMs?: number
  onFailure?(): void
}

/** 磁盘操作只在原事务提交后执行。仍有引用时无需删除，最后一次解除引用会再次入队。 */
export async function processAttachmentCleanup(options: CleanupOptions, pending?: readonly CleanupRow[]): Promise<number> {
  const { pool, concurrency = 1, deferMs = 5000 } = options
  const rows = pending ?? (await pool.query<CleanupRow>(`SELECT user_id,storage_key,generation::text
    FROM gugu_im_history_retention_storage WHERE next_attempt_at<=clock_timestamp()
    ORDER BY next_attempt_at,user_id,storage_key LIMIT 500`)).rows
  let cursor = 0, processed = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, async () => {
    while (cursor < rows.length && !options.shouldStop()) {
      const row = rows[cursor++]!
      const identity = [row.user_id, row.storage_key, row.generation]
      try {
        validateKey(normalizeFileOwnerId(row.user_id), row.storage_key)
        await options.removeIfUnreferenced(row.user_id, row.storage_key)
        await pool.query('DELETE FROM gugu_im_history_retention_storage WHERE user_id=$1 AND storage_key=$2 AND generation=$3', identity)
        processed++
      } catch {
        options.onFailure?.()
        await pool.query(`UPDATE gugu_im_history_retention_storage SET attempts=LEAST(attempts+1,1000),
          next_attempt_at=clock_timestamp()+$4*interval '1 millisecond' WHERE user_id=$1 AND storage_key=$2 AND generation=$3`,
        [...identity, deferMs])
      }
    }
  }))
  return processed
}

export function createSessionAttachmentCleanup(pool: Pick<Pool, 'query' | 'connect'>, storageRoot: string): SessionAttachmentCleanup<Database> {
  const { removeUnreferenced } = createPostgresChatAttachmentDraftDeletePorts(pool, storageRoot, { strictCleanup: true })
  const options = { pool, removeIfUnreferenced: removeUnreferenced }
  return {
    async stage(tx, owner, keys) {
      const pending = await enqueueAttachmentCleanup(tx, owner, keys)
      return async () => { await processAttachmentCleanup({ ...options, shouldStop: () => false }, pending) }
    },
    async sweep(shouldStop) { await processAttachmentCleanup({ ...options, shouldStop }) },
  }
}
