import { createHostRagSources } from '@gugu/core/agent/rag'
import {
configureRagJieba, createKnowledgeRagSource,
createMemoryRagSource, createSqlRagRebuildWorker,
enqueueMissingAgentRagBaselines,
createSqlMemoryScopeStateReader
} from '@gugu/core/agent/rag'
import type { SqlDataRuntime } from '@gugu/core/data'
import type { AgentKnowledgeReadStore } from '@gugu/core/agent/knowledge/overview'
import { startRagIndexWorker, type RagIndexWorkerOptions } from './worker.js'
import { createLocalAgentMemoryRagStore } from './memory.js'
import { createPostgresAgentMemoryIndexScopeReader } from './scopes.js'
import { getAgentRagJieba } from './jieba.js'

/**
 * Production PostgreSQL source set for the persistent RAG index.
 * Every source delegates to a Core domain reader or an explicitly injected owner-bound
 * storage port. Memory indexing is enabled only with an injected storage root; its Host
 * cursor reader enumerates owner scopes for rebuilding and does not grant query access.
 * Knowledge is enabled only when Host injects its authorized FS reader.
 */
export function createAgentRagRebuildWorker(core: SqlDataRuntime, options: { knowledgeStore?: AgentKnowledgeReadStore; memoryStorageRoot?: string } = {}) {
  const memoryStore = options.memoryStorageRoot ? createLocalAgentMemoryRagStore(options.memoryStorageRoot) : undefined
  const sources = {
    ...createHostRagSources(core),
    ...(options.knowledgeStore ? { knowledge: createKnowledgeRagSource(options.knowledgeStore) } : {}),
    ...(memoryStore ? { memory: createMemoryRagSource({
      storage: memoryStore,
      scopeState: { getMemoryScopeState: createSqlMemoryScopeStateReader(core.db) },
      scopes: createPostgresAgentMemoryIndexScopeReader(core.db),
    }) } : {}),
  } as const
  const work = createSqlRagRebuildWorker(core.db, core.backend, sources)
  return { work, sources: Object.keys(sources) }
}

/** Host 生命周期入口：统一装配可用来源、持久 Worker 与单消费者调度器。 */
export function startAgentRagIndexWorker(core: SqlDataRuntime, options: Omit<RagIndexWorkerOptions, 'work'> & { knowledgeStore?: AgentKnowledgeReadStore; memoryStorageRoot?: string }) {
  const { knowledgeStore, memoryStorageRoot, ...schedulerOptions } = options
  const { work, sources } = createAgentRagRebuildWorker(core, { knowledgeStore, memoryStorageRoot })
  // 索引分词与查询共用 1.7.7 Jieba；Worker 是独立生产入口，不能依赖 Agent 查询先初始化全局分词器。
  if (schedulerOptions.enabled) configureRagJieba(getAgentRagJieba())
  if (schedulerOptions.enabled) {
    const missing = (['knowledge', 'memory'] as const).filter(source => !sources.includes(source))
    if (missing.length) throw new Error('Node RAG Worker 来源未完整')
  }
  let baselineEnqueued = false
  const scheduler = startRagIndexWorker({
    ...schedulerOptions,
    work: async signal => {
      if (!baselineEnqueued) {
        await enqueueMissingAgentRagBaselines(core.db, core.backend, sources)
        baselineEnqueued = true
      }
      return work(signal)
    },
  })
  return { sources, stop: scheduler.stop }
}
