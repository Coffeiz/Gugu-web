import type { SessionSearchPort, SessionSearchHit } from '../tools/sessions/index.js'
import type { AgentObservationPort } from '../observation.js'
import type { RunIdentity } from '../models.js'
import type { SqlDataRuntime } from '../../data/runtime.js'
import { createSqlAgentSessionSearchSources } from './data.js'
import { configureRagJieba, type RagJieba } from '../rag/tokenizer.js'
import { createSqlRagSessionSearch } from '../rag/session-source.js'
import { getAgentRagJieba } from '../rag/node-jieba.js'

interface AgentSessionRagSearch {
  search(ownerId: string, queries: string[], mode: 'OR' | 'AND', limit: number, signal: AbortSignal): Promise<SessionSearchHit[]>
}

/** RAG 由宿主显式装配，近期会话和命中归属使用共享领域查询。 */
export function createAgentSessionSearchPort(core: Pick<SqlDataRuntime, 'db' | 'backend'>,
  rag: AgentSessionRagSearch): SessionSearchPort {
  const source = createSqlAgentSessionSearchSources(core.db, core.backend)
  return {
    recent: (identity, limit, signal) => source.recent(identity.ownerId, limit, signal),
    search: (identity, queries, mode, limit, signal) => rag.search(identity.ownerId, queries, mode, limit, signal),
    resolve: (identity, hit, signal) => source.resolve(identity.ownerId, hit, signal),
  }
}

export function createCoreAgentSessionSearchPort(core: Pick<SqlDataRuntime, 'db' | 'backend'>,
  jieba: RagJieba = getAgentRagJieba(), trace?: { identity: RunIdentity; observation?: AgentObservationPort }): SessionSearchPort {
  configureRagJieba(jieba)
  return createAgentSessionSearchPort(core, { search: createSqlRagSessionSearch(core.db, core.backend, trace) })
}
