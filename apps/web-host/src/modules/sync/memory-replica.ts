import type { Pool } from 'pg'
import type { Kysely } from 'kysely'
import type { Database } from '@gugu/core/data'
import { invalidateAgentMemoryRagInTransaction } from '@gugu/core/agent/rag'
import { openLocalFile, removeLocalFile, writeLocalFile } from '@gugu/fs/node'
import { syncPersonalMemory, type MemoryReplicaState } from '@gugu/sync/memory/replica'
import { maxMemoryValueBytes, personalMemoryFiles, type MemoryFile } from '@gugu/sync/memory/records'
import { createMemoryRecordStore } from '@gugu/sync/memory/store'
import { lockOwnerMemory, lockOwnerMemoryArchive } from '../../shared/owner-memory-lock.js'

export function createWebHostMemoryReplica(pool: Pool, database: Kysely<Database>, storageRoot: string) {
  const store = createMemoryRecordStore(pool)
  const pending = new Map<string, Promise<unknown>>()

  async function reconcile(owner: string) {
    const before = pending.get(owner) ?? Promise.resolve()
    const run = before.catch(() => {}).then(async () => {
      if (!(await pool.query('SELECT 1 FROM gugu_sync.memory_devices WHERE owner_id=$1 LIMIT 1', [owner])).rowCount) return
      const scope = owner + '/.agent/memories/'
      async function read(file: MemoryFile) {
        const opened = await openLocalFile(storageRoot, scope + personalMemoryFiles[file])
        if (!opened) return undefined
        try {
          if (opened.size > maxMemoryValueBytes) throw new RangeError('记忆正文超过同步上限')
          return new TextDecoder('utf-8', { fatal: true }).decode(await opened.handle.readFile())
        } finally {
          await opened.handle.close()
        }
      }

      const applied = await syncPersonalMemory('webhost:' + owner, {
        async load() {
          const { rows: [row] } = await pool.query<{ state: MemoryReplicaState }>(
            'SELECT state FROM gugu_sync.memory_host_replica WHERE owner_id=$1', [owner])
          return row?.state ?? { cursor: '0', records: [] }
        },
        read,
        apply: (file, expected, content) => database.transaction().execute(async tx => {
          await lockOwnerMemory(tx, owner)
          const archive = await lockOwnerMemoryArchive(tx, owner)
          if (!archive || archive.busy || await read(file) !== expected) return false
          const path = scope + personalMemoryFiles[file]
          if (content === undefined) await removeLocalFile(storageRoot, path)
          else await writeLocalFile(storageRoot, path, content)
          if (file === 'pattern') await removeLocalFile(storageRoot, scope + 'pattern_vec.json')
          await invalidateAgentMemoryRagInTransaction(tx, 'postgres', owner)
          return true
        }),
        async save(state) {
          await pool.query(`INSERT INTO gugu_sync.memory_host_replica(owner_id,state) VALUES($1,$2)
            ON CONFLICT(owner_id) DO UPDATE SET state=excluded.state`, [owner, JSON.stringify(state)])
        },
      }, {
        async push(mutation) {
          const result = await store.push(owner, mutation)
          if (!result) throw new Error('WebHost 记忆变更无效')
          return result
        },
        async pull(cursor) {
          const result = await store.pull(owner, cursor)
          if (!result) throw new Error('WebHost 记忆同步游标无效')
          return result
        },
      }, AbortSignal.timeout(30_000))
      if (!applied) throw new Error('WebHost 记忆同期变化，等待重新同步')
    })
    pending.set(owner, run)
    try {
      await run
    } finally {
      if (pending.get(owner) === run) pending.delete(owner)
    }
  }

  return { store, reconcile }
}
