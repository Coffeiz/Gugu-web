import { stableJson } from '@gugu/core/agent'
import type { DesktopMemoryFiles } from '@gugu/core/agent/memory/desktop-files'
import type { RagQueryEmbeddingSettings } from '@gugu/core/agent/rag'
import {
  createHostRagSources, createKnowledgeRagSource, createMemoryRagSource, createSqlMemoryScopeStateReader,
} from '@gugu/core/agent/rag'
import type { SqlDataRuntime } from '@gugu/core/data'
import {
  createLocalAgentKnowledgeReadStore, createSqliteAgentMemoryRagStorage, createSqliteAgentMemoryRagVectors,
} from '@gugu/core/host/memory'
import { type NodeProviderTransportOptions } from '@gugu/model-gateway/providers/transport/node'
import { startDesktopRagWorker } from './rag-worker.js'

export function startAccountRag(core: SqlDataRuntime, ownerId: string, memoryFiles: DesktopMemoryFiles | undefined,
  knowledgeStore: ReturnType<typeof createLocalAgentKnowledgeReadStore>) {
  const { db } = core
  let embeddingGeneration = 0
  let memoryEmbedding: {
    settings: RagQueryEmbeddingSettings
    resolveProxy: NodeProviderTransportOptions['resolveProxy']
    controller: AbortController
  } | undefined
  const memorySource = createMemoryRagSource({
    storage: createSqliteAgentMemoryRagStorage(db, memoryFiles),
    scopeState: { getMemoryScopeState: createSqlMemoryScopeStateReader(db) },
    scopes: async () => [],
  })
  let memoryWarmup: Promise<void> | undefined
  const ragSources = {
    ...createHostRagSources(core),
    memory: async (...args: Parameters<typeof memorySource>) => {
      const documents = await memorySource(...args)
      const [owner, , signal] = args
      const config = memoryEmbedding
      if (config && signal && owner === ownerId && memoryFiles && !signal.aborted) {
        const warmupSignal = AbortSignal.any([signal, config.controller.signal])
        memoryWarmup = (memoryWarmup ?? Promise.resolve()).then(async () => {
          if (warmupSignal.aborted) return
          const vectors = await createSqliteAgentMemoryRagVectors(db, owner, config.settings, memoryFiles, config.resolveProxy)
          try { await vectors.warmDocuments(documents, warmupSignal) }
          finally { await vectors.close() }
        }).catch(() => {})
      }
      return documents
    },
    knowledge: createKnowledgeRagSource(knowledgeStore),
  }
  const ragWorker = startDesktopRagWorker(db, ownerId, ragSources, () => embeddingGeneration)

  function invalidateEmbedding() {
    embeddingGeneration++
    memoryEmbedding?.controller.abort()
    memoryEmbedding = undefined
  }
  return {
    get generation() { return embeddingGeneration },
    enqueueMemoryRebuild: ragWorker.enqueueMemoryRebuild,
    invalidateEmbedding,
    updateEmbedding(embedding: RagQueryEmbeddingSettings | undefined, resolveProxy: NodeProviderTransportOptions['resolveProxy']) {
      const embeddingChanged = stableJson(memoryEmbedding?.settings ?? null) !== stableJson(embedding ?? null)
        || Boolean(memoryEmbedding?.resolveProxy) !== Boolean(embedding && resolveProxy)
      if (embeddingChanged) {
        memoryEmbedding?.controller.abort()
        memoryEmbedding = embedding ? { settings: embedding, resolveProxy, controller: new AbortController() } : undefined
      }
      return embeddingChanged
    },
    get lastMemoryRevision() { return ragWorker.lastMemoryRevision },
    async close() {
      invalidateEmbedding()
      try { await ragWorker.close() } finally { await memoryWarmup }
    },
  }
}
