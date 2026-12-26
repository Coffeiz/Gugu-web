import { modelNetwork } from '@gugu/model-gateway'
import { completeStandaloneText, normalizedApiKey, providerSelection, type ProviderConfig } from '@gugu/model-gateway/providers'
import { createNodeProviderTransport } from '@gugu/model-gateway/node'
import { createHash, randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import type { Database } from '@gugu/core/data'
import type { Kysely } from 'kysely'
import { createMemoryCompactionStore } from '@gugu/sync/memory/compaction'
import { createMemoryCompactionDispatch, memoryCompactionPrompt } from '@gugu/sync/memory/dispatch'
import { createMemoryHistoryStore } from '@gugu/sync/memory/history'
import { createNativeMemoryHistory, installNativeMemoryHistory } from '@gugu/sync/memory/native-history'
import { syncMemoryHistory, type MemoryHistoryProgress, type MemorySummaryChange } from '@gugu/sync/memory/history-replica'
import type { createMemoryRecordStore } from '@gugu/sync/memory/store'

export function createWebHostMemoryCompaction(pool: Pool, db: Kysely<Database>, records: ReturnType<typeof createMemoryRecordStore>,
  readDefault: () => ProviderConfig, environment: NodeJS.ProcessEnv) {
  const store = createMemoryCompactionStore(pool)
  const history = createMemoryHistoryStore(pool)
  const pending = new Map<string, Promise<unknown>>()
  const dispatch = createMemoryCompactionDispatch(store, {
    candidates: records.desktopCandidates,
    published(owner) { void synchronize(owner).catch(() => {}) },
    async resolveHost(owner) {
      const config = readDefault()
      const provider = config.provider?.trim().toLowerCase()
      const local = provider === 'local' || provider === 'ollama' && config.ollama_mode !== 'cloud'
      if (!config.model?.trim() || (!local && !normalizedApiKey(config.api_key))) return null
      providerSelection(config)
      return async (payload, signal) => {
        const transport = createNodeProviderTransport({ ...modelNetwork(environment), allowLocal: local, writeTimeoutMs: 30_000 })
        try {
          const text = await completeStandaloneText({
            ...memoryCompactionPrompt(payload), config, thinking: 'disabled', signal,
            maxTokens: Math.min(config.max_tokens ?? 8192, 8192),
            identity: { ownerId: owner, sessionId: 'memory-compaction', runId: randomUUID() },
          }, { transport, digest: value => createHash('sha256').update(JSON.stringify(value)).digest('hex') })
          return { summary: text }
        } finally {
          await transport.close?.()
        }
      }
    },
  })

  async function synchronize(owner: string) {
    const prior = pending.get(owner) ?? Promise.resolve()
    const next = prior.catch(() => {}).then(async () => {
      if (!await records.hasEnabledDevice(owner)) return
      const { rows: [saved] } = await pool.query<{ history: MemoryHistoryProgress }>(
        'SELECT history FROM gugu_sync.memory_host_replica WHERE owner_id=$1', [owner])
      const native = createNativeMemoryHistory(db, 'postgres', owner, 'webhost:' + owner)
      await syncMemoryHistory(saved?.history ?? { upload: '0', download: '0', summaries: '0' }, native, {
          async append(turn) {
            const result = await history.append(owner, turn)
            if (!result) throw new Error('WebHost 会话同步批次无效')
            return result
          },
          pull: cursor => history.pull(owner, cursor),
          summaries: cursor => store.pull(owner, cursor) as Promise<MemorySummaryChange[]>,
        }, async state => {
          await pool.query(`INSERT INTO gugu_sync.memory_host_replica(owner_id,state,history)
            VALUES($1,'{"cursor":"0","records":[]}'::jsonb,$2)
            ON CONFLICT(owner_id) DO UPDATE SET history=excluded.history`, [owner, JSON.stringify(state)])
        }, AbortSignal.timeout(30_000))
      for (const item of await native.pendingCompactions()) {
        if (await request(owner, item.streamId, item.turnId))
          await native.confirmCompaction(item.streamId, item.turnId)
      }
    })
    pending.set(owner, next)
    try { await next } finally { if (pending.get(owner) === next) pending.delete(owner) }
  }

  async function request(owner: string, streamId: string, throughTurnId: string) {
    const candidate = await history.compactable(owner, streamId, throughTurnId)
    if (!candidate) return true
    await store.enqueue(owner, candidate.input, candidate.payload)
    // 已有同一前缀的任务时可以唤醒执行者，发布仍由租约和水位校验决定。
    void dispatch.kick(owner).catch(() => {})
    return store.covers(owner, streamId, candidate.target)
  }

  async function delegate(owner: string, sessionId: number, throughRun: string) {
    if (!await records.hasEnabledDevice(owner)) return false
    await createNativeMemoryHistory(db, 'postgres', owner, '').queueCompaction(sessionId, throughRun)
    void synchronize(owner).catch(() => {})
    return true
  }

  return { history, store, dispatch, request, synchronize, delegate, install: () => installNativeMemoryHistory(db, 'postgres') }
}
