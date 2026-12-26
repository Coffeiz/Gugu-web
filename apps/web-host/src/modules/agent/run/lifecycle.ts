import { createSessionHistoryMaintenance } from '@gugu/core/agent-sessions'
import { createPostgresChatAttachmentDraftDeletePorts } from '../attachments/persistence.js'
import { sessionModelChoice } from '../../byok/model-catalog.js'
import { withBorrowedAgentPostgres } from '@gugu/core/data'
import { withPostgresTransaction } from '../../../adapters/database/postgres-transaction.js'
import { createSerialWorker, type SerialWorker } from '../../../workers/admission.js'
import { randomUUID } from 'node:crypto'
import { createAgentDispatchRuntime, createAgentInbox, createAgentRunStateReader, createSubagentDeliveryStore, flushBackgroundWaits, readBackgroundWakeCandidates, readNextBackgroundWaitDeadline, writeBackgroundWakeAnchor } from '@gugu/core/agent'
import type { AgentObservationPort, CanonicalRunContext, RunIdentity } from '@gugu/core/agent'
import type { Pool } from 'pg'
import type { Kysely } from 'kysely'
import type { Database } from '@gugu/core/data'
import { createRedisAgentCancellationCommands } from '../../../adapters/cache/redis-events.js'
import { createRedisLiveSubscription } from '../../../adapters/cache/redis-live-subscription.js'
import type { AgentChatInput, AgentChatService } from '../chat/routes.js'
import { createAgentRunEventStream } from './stream.js'
import { createPostgresAgentDispatch, enqueueAgentRunLocked, type AgentDispatchLease, type RunModelPin } from './dispatch.js'
import { createRedisAgentRunCancellationPort } from './cancel.js'
import { createPostgresAgentRunStore } from './store.js'
import { createPostgresAgentRunStartupStore, migrateWebSubagentStartups, registerAgentRunStartupLocked } from './start.js'
import { createPostgresWebAgentChatPreparation } from '../chat/web.js'

/**
 * Web Agent 的持久 Chat/dispatch 生命周期。业务上下文、Provider、工具授权与执行能力
 * 由调用方提供的 Reconstructor 负责；本模块只组合既有 Core Harness 与 PG/Redis 端口。
 */
export function createWebAgentRunLifecycle(options: {
  pool: Pick<Pool, 'query' | 'connect'>
  secretKey: string
  db?: Kysely<Database>
  background?: Pick<import('@gugu/core/agent').BackgroundShell, 'startRecovery'>
  subagents?: Pick<ReturnType<typeof import('@gugu/core/agent').createSubagentService>, 'cancelChildren'>
  observation?: AgentObservationPort
  runAgent?: SerialWorker
  storageRoot?: string
  redisUrl: string
  dispatchTtlSeconds: number
  accessVersion(identity: RunIdentity): Promise<string>
  pin?(identity: RunIdentity, credentialId?: number | string | null, effort?: string): Promise<RunModelPin & { accessVersion: string }>
  reconstruct: ReturnType<typeof import('./reconstruct.js').createWebAgentReconstructor>
  reconstructChild?: ReturnType<typeof import('./reconstruct.js').createWebAgentReconstructor>
  project(event: import('@gugu/core/agent').RunEvent): Promise<readonly import('../chat/routes.js').AgentChatEvent[]>
  diagnose(code: 'scan_failed' | 'worker_failed' | 'subscription_failed'): void
}): { service: AgentChatService; start(): Promise<void>; close(): Promise<void> } {
  if (!options.redisUrl.trim()) throw new TypeError('Web Agent 持久运行需要 Redis')
  if (!options.secretKey.trim()) throw new TypeError('Web Agent 持久运行密钥未配置')
  const history = options.db && options.storageRoot ? createSessionHistoryMaintenance(options.db, 'postgres',
    createPostgresChatAttachmentDraftDeletePorts(options.pool, options.storageRoot).removeUnreferenced) : undefined
  const redis = createRedisAgentCancellationCommands(options.redisUrl)
  const subscribe = createRedisLiveSubscription(options.redisUrl)
  const dispatch = createPostgresAgentDispatch(options.pool, options.secretKey, undefined, ['web'], { subagentWaits: Boolean(options.db) })
  const startup = createPostgresAgentRunStartupStore(options.pool)
  // 该 store 仅为事件读取提供解密和 owner 约束；实际提交由每个 Reconstructor
  // 的绑定 history writer 执行，避免从全局默认值推断模型用量配置。
  const eventStore = createPostgresAgentRunStore<CanonicalRunContext>(options.pool, options.secretKey, {
    async writeHistory() { throw new Error('只读 Agent event store 不接受历史写入') },
  })
  const events = createAgentRunEventStream({
    readEventsAfter: eventStore.readEventsAfter,
    readState: createAgentRunStateReader({ read: dispatch.readStreamCheckpoint }, startup, dispatch),
  }, redis, subscribe)
  const preparation = createPostgresWebAgentChatPreparation(options.pool, {
    storageRoot: options.storageRoot,
    dispatchSecret: options.secretKey,
    dispatchTtlSeconds: options.dispatchTtlSeconds,
    observation: options.observation,
  })
  const cancellation = createRedisAgentRunCancellationPort(redis, subscribe)
  const runAgent = options.runAgent ?? createSerialWorker()
  async function isChild(owner: string, session: string) {
    if (!options.reconstructChild) return false
    const result = await options.pool.query("SELECT 1 FROM agent_sessions WHERE user_id=$1 AND id=$2 AND source='subagent'", [owner, session])
    return result.rowCount === 1
  }
  const backgroundWaitDb = options.db
  const backgroundInbox = backgroundWaitDb ? createAgentInbox(backgroundWaitDb, options.secretKey) : null
  async function enqueueWake(parent: RunIdentity) {
    const identity = { ...parent, runId: randomUUID() }
    const pin = await options.pin?.(identity, await sessionModelChoice(options.pool, identity))
    const accessVersion = pin?.accessVersion ?? await options.accessVersion(identity)
    await withPostgresTransaction(options.pool, async client => {
      const session = await client.query<{ last_message_seq: string }>(`SELECT last_message_seq FROM agent_sessions
        WHERE user_id=$1 AND id=$2 AND source='web' AND execution_state='idle' AND active_run_id IS NULL
        FOR UPDATE`, [identity.ownerId, identity.sessionId])
      if (!session.rows[0]) return
      const pending = await client.query(`SELECT 1 FROM agent_run_dispatch
        WHERE user_id=$1 AND session_id=$2 AND state IN ('queued','selected') LIMIT 1`, [identity.ownerId, identity.sessionId])
      if (pending.rowCount) return
      const sequence = Number(session.rows[0].last_message_seq) + 1
      const anchor = await withBorrowedAgentPostgres(client, async tx => {
        if (!(await readBackgroundWakeCandidates(tx, identity.ownerId, identity.sessionId)).length) return null
        return writeBackgroundWakeAnchor(tx, identity, sequence, new Date().toISOString(), 'postgres')
      })
      if (anchor === null) return
      await client.query('UPDATE agent_sessions SET last_message_seq=$3 WHERE user_id=$1 AND id=$2',
        [identity.ownerId, identity.sessionId, sequence])
      if (!await registerAgentRunStartupLocked(client, identity)) throw new Error('后台唤醒启动登记失败')
      await enqueueAgentRunLocked(client, options.secretKey, identity, {
        v: 2, source: 'web', userMessageId: anchor, locale: null, origin: null, accessVersion,
        ...(pin ? { model: { modelIdentity: pin.modelIdentity, accessScopeHash: pin.accessScopeHash } } : {}),
      }, options.dispatchTtlSeconds)
    })
  }
  const lifecycle = createAgentDispatchRuntime<CanonicalRunContext, AgentDispatchLease, AgentChatInput>({
    dispatch,
    worker: {
      async reconstruct(lease) {
        const { ownerId, sessionId } = lease.identity
        return await isChild(ownerId, sessionId) ? options.reconstructChild!(lease) : options.reconstruct(lease)
      },
      async runExclusive(task, owner, session) {
        if (await isChild(owner, session)) return task()
        return runAgent(task)
      },
      async afterSettled(owner, session) {
        await history?.afterSettled(owner, session, () => options.diagnose('worker_failed'))
      },
    },
    supervisor: {
      async nextScanDeadline() {
        return backgroundWaitDb ? readNextBackgroundWaitDeadline(backgroundWaitDb, null) : null
      },
      async scanReady(signal) {
        if (!backgroundWaitDb || !backgroundInbox || signal.aborted) return
        await flushBackgroundWaits(backgroundWaitDb, null, Date.now(), backgroundInbox.enqueueBackgroundWait)
        for (const candidate of await readBackgroundWakeCandidates(backgroundWaitDb, null, undefined, 'postgres')) {
          if (signal.aborted) break
          try { await enqueueWake(candidate) } catch { options.diagnose('scan_failed') }
        }
      },
      concurrency: options.reconstructChild ? 8 : 1, publish: redis.publish, subscribe, diagnose: options.diagnose,
    },
    chat: {
      cancellation: {
        ...cancellation,
        async request(identity) {
          await cancellation.request(identity)
          void options.subagents?.cancelChildren(identity).catch(() => options.diagnose('worker_failed'))
        },
      },
      async prepare(ownerId, input, origin) {
        const runId = randomUUID()
        const result = await preparation(ownerId, input, runId, {
          mode: 'dispatch', origin: origin ?? null,
          accessVersion: identity => options.accessVersion(identity),
          pin: options.pin,
          ttlSeconds: options.dispatchTtlSeconds,
        })
        return { identity: { ownerId, sessionId: String(result.sessionId), runId: result.runId }, userMessageId: result.userMessageId, replay: 'replay' in result }
      },
      events,
      project: options.project,
      async failStart(identity) { await startup.failStart(identity) },
    },
  })
  if (!options.db) return lifecycle
  const db = options.db
  const deliveries = createSubagentDeliveryStore(db, options.secretKey, undefined, 'postgres')
  return { ...lifecycle, async start() {
    // 未初始化业务库时保留管理端配置入口，不启动 Agent 恢复和调度。
    const { rows: [schema] } = await options.pool.query("SELECT to_regclass('agent_run_checkpoints') IS NOT NULL AS ready")
    if (!schema?.ready) return
    await migrateWebSubagentStartups(db, options.secretKey)
    await deliveries.repairTerminalDeliveries(eventStore)
    await options.background?.startRecovery()
    await lifecycle.start()
  } }
}
