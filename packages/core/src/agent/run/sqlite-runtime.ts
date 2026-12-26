import type { Kysely, Transaction } from 'kysely'
import type { Database } from '../../data/schema.js'
import { formatAgentHistoryMessageTime } from '../context/history/time.js'
import { applySqliteAgentSnapshot } from '../context/sqlite-source.js'
import { createAgentChatService } from '../chat-service.js'
import type { AgentRunner, CanonicalRunContext, RunIdentity } from '../models.js'
import { createAgentRuntime, type AgentRuntimeOptions } from '../runtime.js'
import { projectAgentRunEvent, type AgentRunEventProjection } from './event-projection.js'
import { createSqliteAgentAdmission } from './sqlite-admission.js'
import { hasDurableHistoryCompaction } from './history-compaction.js'
import { writeSqliteAgentHistory } from './sqlite-history.js'
import { createSqliteAgentRunCoordination } from './sqlite-coordination.js'
import { createSqliteAgentRunLeasePort, createSqliteAgentRunStore } from './sqlite-store.js'

interface SqliteAgentPersistenceOptions<C> {
  db: Kysely<Database>
  secret: string
  admission: NonNullable<Parameters<typeof createSqliteAgentAdmission>[1]>
  history: Parameters<typeof createSqliteAgentRunStore<C>>[2]
  projection: AgentRunEventProjection
  settleStoppedRun?: (identity: RunIdentity) => Promise<void>
  diagnose?: (code: 'finalization_hook_failed', failure: { identity: RunIdentity; phase: 'idle'; error: unknown }) => void
}

/** 所有本机运行端口借用同一个 SQLite 连接，只在事务提交后唤醒订阅。 */
export function createSqliteAgentPersistence<C>(options: SqliteAgentPersistenceOptions<C>) {
  const store = createSqliteAgentRunStore<C>(options.db, options.secret, options.history)
  const leases = createSqliteAgentRunLeasePort(options.db)
  const coordination = createSqliteAgentRunCoordination(options.db, store)
  const admission = createSqliteAgentAdmission(options.db, options.admission)
  return {
    store,
    leases,
    cancellation: coordination.cancellation,
    events: coordination.events,
    createChat(harness: Pick<AgentRunner<C>, 'start' | 'cancel'>) {
      return createAgentChatService({
        ...admission,
        ...coordination,
        async failStart(identity) {
          try { await coordination.failStart(identity) }
          catch (error) {
            try { options.diagnose?.('finalization_hook_failed', { identity, phase: 'idle', error }) }
            catch { /* 诊断失败不得阻止后续结算。 */ }
          }
          await options.settleStoppedRun?.(identity)
        },
        diagnose: options.diagnose,
        harness,
        project: event => projectAgentRunEvent(event, options.projection),
      })
    },
  }
}

export interface SqliteAgentRuntimeOptions extends Omit<SqliteAgentPersistenceOptions<CanonicalRunContext>, 'history'>,
  Omit<AgentRuntimeOptions, 'runtime'> {
  history?: Omit<SqliteAgentPersistenceOptions<CanonicalRunContext>['history'], 'writeHistory' | 'applyPreparedContext'>
  runtime: Omit<AgentRuntimeOptions['runtime'], 'store' | 'leases' | 'cancellation'>
  sharedHistoryCompaction?: {
    enabled(): Promise<boolean>
    stage(tx: Transaction<Database>, session: number, throughRun: string): Promise<void>
  }
}

/** 本机直连 Harness；调用方提供可信数据、模型、工具和交互端口。 */
export function createSqliteAgentRuntime(options: SqliteAgentRuntimeOptions) {
  const delegated = new WeakSet<CanonicalRunContext>()
  const persistence = createSqliteAgentPersistence<CanonicalRunContext>({
    ...options,
    diagnose: options.diagnose ?? options.runtime.diagnose,
    history: { ...options.history, applyPreparedContext: applySqliteAgentSnapshot,
      writeHistory: (tx, identity, history, checkpoint) =>
        writeSqliteAgentHistory(tx, identity, history, checkpoint,
          delegated.has(history.context) ? options.sharedHistoryCompaction?.stage : undefined),
    },
  })
  const store: typeof persistence.store = {
    ...persistence.store,
    async prepareFinalHistory(_identity, _lease, history) {
      if (!hasDurableHistoryCompaction(history.context)) return
      if (await options.sharedHistoryCompaction?.enabled().catch(() => false)) {
        delegated.add(history.context)
        return () => { delegated.delete(history.context) }
      }
    },
  }
  const agent = createAgentRuntime({
    observation: options.observation,
    context: {
      ...options.context,
      preparation: { ...options.context.preparation, formatMessageTime: formatAgentHistoryMessageTime },
    },
    runPreparation: options.runPreparation,
    executor: options.executor,
    provider: options.provider,
    runtime: {
      ...options.runtime,
      store,
      leases: persistence.leases,
      cancellation: persistence.cancellation,
      async publish(event, signal) {
        await options.runtime.publish(event, signal)
        await persistence.events.notify(event.identity)
      },
    },
  })
  return { ...agent, service: persistence.createChat(agent.harness) }
}
