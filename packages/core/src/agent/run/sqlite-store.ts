import { randomUUID } from 'node:crypto'
import { registerBackgroundWait } from '../subagent/background-wait.js'
import { sql, type Kysely, type Transaction } from 'kysely'
import { dataContext } from '../../contracts/index.js'
import type { Database } from '../../data/schema.js'
import { RunStoreRejected, type Lease, type RunCheckpoint, type RunEvent, type RunIdentity } from '../models.js'
import { terminalRunStates } from './lifecycle.js'
import type { LeasePort, RunStore } from '../ports.js'
import { createAgentInbox } from '../subagent/inbox.js'
import { createSqlAgentPendingQueue } from '../sessions/pending-queue.js'
import { claimDesktopChatAttachments } from '../attachments/desktop-store.js'
import { markSubagentExecutionRunning, createSubagentDeliveryStore } from '../subagent/delivery-store.js'
import { createBackgroundCheckpointCodec, type EncodedCheckpointContext } from './checkpoint-worker.js'
import { assertRunCheckpoint, assertRunEventTransition, assertRunIdentity, createAgentRunCodec, sameRunIdentity } from './codec.js'
import { createSqliteAgentEvents } from './sqlite-events.js'

type RunCommit<C> = Parameters<RunStore<C>['commit']>[0]

/** 会话已被另一个未结束的运行占用：本次租约接管必须整体回滚。 */
class AgentSessionOccupiedError extends Error {
  constructor() {
    super('Agent run 会话已被占用')
    this.name = 'AgentSessionOccupiedError'
  }
}
interface CheckpointRow {
  status: string; version: number; sequence: number; nonce: Buffer; payload: Buffer
  context_version: number | null; context_nonce: Buffer | null; context_payload: Buffer | null
}
export interface PreviousSqliteCheckpoint {
  readonly hasContext: boolean
  readonly continuationRef?: string
}

function checkpointMetadata(checkpoint: RunCheckpoint<unknown>): PreviousSqliteCheckpoint {
  const context = checkpoint.context
  const reference = context && typeof context === 'object' && 'continuationRef' in context ? context.continuationRef : undefined
  return { hasContext: context !== null, continuationRef: typeof reference === 'string' ? reference : undefined }
}

export function sqliteAgentRunScope(identity: RunIdentity) {
  assertRunIdentity(identity)
  const owner = dataContext(identity.ownerId).ownerId.replaceAll('-', '')
  return { owner, session: Number(identity.sessionId), run: identity.runId }
}

async function assertLease(db: Kysely<Database>, identity: RunIdentity, lease: Lease, now: number) {
  const { owner, session, run } = sqliteAgentRunScope(identity)
  const result = await sql`SELECT 1 FROM agent_run_leases AS lease
    JOIN agent_sessions AS session ON session.id=lease.session_id AND session.user_id=lease.user_id
    WHERE lease.user_id=${owner} AND lease.session_id=${session} AND lease.run_id=${run}
      AND lease.token=${lease.token} AND lease.fence=${lease.fence} AND lease.expires_at_ms > ${now}`.execute(db)
  if (!result.rows.length) throw new RunStoreRejected('lease_lost')
}

/** 接入与 Web 相同的加密 RunStore 协议，SQLite 使用 Core 的即时写事务作 CAS 边界。 */
export function createSqliteAgentRunStore<C>(
  db: Kysely<Database>,
  secret: string,
  options: {
    backgroundWaitEnabled?: boolean
    trackSubagentExecution?: boolean
    now?: () => number
    onSubagentWaitCommitted?(identity: RunIdentity, deadline: number): void
    onSubagentDeliveryCommitted?(parent: RunIdentity): void | Promise<void>
    applyPreparedContext?: (tx: Transaction<Database>, identity: RunIdentity, context: C) => Promise<void>
    persistPrivateContext?: (tx: Transaction<Database>, identity: RunIdentity, next: RunCheckpoint<C>, previous: PreviousSqliteCheckpoint | null) => Promise<void | boolean>
    writeHistory: (tx: Transaction<Database>, identity: RunIdentity, history: NonNullable<RunCommit<C>['history']>, checkpoint: RunCheckpoint<C>) => Promise<void>
  },
): RunStore<C> & Required<Pick<RunStore<C>, 'isSubagentPending'>> & {
  readEventsAfter(identity: RunIdentity, sequence: number): Promise<readonly RunEvent[]>
  iterateEventsAfter(identity: RunIdentity, sequence: number): AsyncIterable<RunEvent>
} {
  const codec = createAgentRunCodec(secret)
  const checkpoints = createBackgroundCheckpointCodec(secret)
  const deliveries = createSubagentDeliveryStore(db, secret, undefined, options.backgroundWaitEnabled ? 'sqlite' : undefined)
  const inbox = createAgentInbox(db, secret)
  const pendingQueue = createSqlAgentPendingQueue(db, 'sqlite', {})
  const now = options.now ?? Date.now
  const outbox = createSqliteAgentEvents(db, codec, now, sqliteAgentRunScope)
  type TokenCursor = Awaited<ReturnType<typeof outbox.append>>
  let latest: { identity: RunIdentity; version: number; metadata: PreviousSqliteCheckpoint; contextVersion?: number; token?: TokenCursor } | undefined
  let readContext: { identity: RunIdentity; version: number; contextVersion: number } | undefined
  const usesPreviousContext = Boolean(options.applyPreparedContext || options.persistPrivateContext)

  function remember(checkpoint: RunCheckpoint<C>, contextVersion?: number, token?: TokenCursor) {
    latest = { identity: { ...checkpoint.identity }, version: checkpoint.version, metadata: checkpointMetadata(checkpoint), contextVersion, token }
  }

  async function transaction<T>(work: (tx: Transaction<Database>) => Promise<T>) {
    try { return await db.transaction().execute(work) }
    catch (error) {
      const code = (error as { code?: string } | null)?.code
      if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY')
        throw new RunStoreRejected('conflict')
      throw error
    }
  }

  async function readRow(conn: Kysely<Database>, identity: RunIdentity) {
    const { owner, session, run } = sqliteAgentRunScope(identity)
    return (await sql<CheckpointRow>`SELECT c.status,c.version,c.sequence,c.nonce,c.payload,
      x.version AS context_version,x.nonce AS context_nonce,x.payload AS context_payload
      FROM agent_run_checkpoints c LEFT JOIN desktop_agent_checkpoint_context x USING(user_id,session_id,run_id)
      WHERE c.user_id=${owner} AND c.session_id=${session} AND c.run_id=${run}`.execute(conn)).rows[0]
  }

  function decode(identity: RunIdentity, row: CheckpointRow) {
    const context = row.context_version === null || !row.context_nonce || !row.context_payload ? undefined
      : { version: row.context_version, nonce: row.context_nonce, payload: row.context_payload }
    return checkpoints.decrypt<C>(identity, row.version, row.nonce, row.payload, context)
  }

  async function encode(checkpoint: RunCheckpoint<C>, reusedVersion?: number) {
    if (checkpoint.context === null) return { ...await checkpoints.encrypt(checkpoint), context: undefined, contextVersion: undefined }
    const contextVersion = reusedVersion ?? checkpoint.version
    const shell = { ...checkpoint, context: null, sqliteContextVersion: contextVersion }
    const [record, context] = await Promise.all([
      checkpoints.encrypt(shell),
      reusedVersion === undefined ? checkpoints.encryptContext(checkpoint.identity, contextVersion, checkpoint.context) : undefined,
    ])
    return { ...record, context, contextVersion }
  }

  async function writeContext(tx: Transaction<Database>, identity: RunIdentity, context: EncodedCheckpointContext) {
    const { owner, session, run } = sqliteAgentRunScope(identity)
    await sql`INSERT INTO desktop_agent_checkpoint_context(user_id,session_id,run_id,version,nonce,payload)
      VALUES(${owner},${session},${run},${context.version},${context.nonce},${context.payload})
      ON CONFLICT(user_id,session_id,run_id) DO UPDATE SET version=excluded.version,nonce=excluded.nonce,payload=excluded.payload`.execute(tx)
  }

  return {
    readSubagentFinals: deliveries.pending,
    ...(options.backgroundWaitEnabled ? { readBackgroundWaitTarget: deliveries.readBackgroundWaitTarget } : {}),
    readAgentInbox: inbox.pending,
    async hasPendingShell(identity) {
      const { rows } = await sql`SELECT 1 FROM agent_background_tasks
        WHERE user_id=${identity.ownerId} AND session_id=${identity.sessionId} AND run_id=${identity.runId}
          AND status IN ('running','queued') LIMIT 1`.execute(db)
      return rows.length > 0
    },
    readSteeredInput: identity => pendingQueue.readSteered(identity.ownerId, Number(identity.sessionId), identity.runId),
    isSubagentPending: deliveries.isPending,
    hasPendingSubagents: deliveries.hasPending,
    async read(identity) {
      const row = await readRow(db, identity)
      if (!row) return null
      const decoded = await decode(identity, row)
      if (row.context_version !== null) readContext = { identity: { ...identity }, version: row.version, contextVersion: row.context_version }
      return decoded
    },
    async create(checkpoint, lease, events) {
      const identity = checkpoint.identity
      assertRunCheckpoint(identity, checkpoint)
      if (checkpoint.version !== 0) throw new TypeError('Agent run 初始 checkpoint 版本必须为 0')
      assertRunEventTransition(identity, 0, checkpoint.sequence, events)
      const { owner, session, run } = sqliteAgentRunScope(identity)
      const { nonce, payload, context, contextVersion } = await encode(checkpoint)
      const token = await transaction(async tx => {
        await assertLease(tx, identity, lease, now())
        const failed = await sql`SELECT 1 FROM agent_run_controls WHERE user_id=${owner} AND session_id=${session}
          AND run_id=${run} AND startup_failed=1`.execute(tx)
        if (failed.rows.length) throw new RunStoreRejected('conflict')
        await sql`INSERT INTO agent_run_checkpoints(user_id,session_id,run_id,version,sequence,status,phase,nonce,payload,updated_at_ms)
          VALUES(${owner},${session},${run},${checkpoint.version},${checkpoint.sequence},${checkpoint.status},${checkpoint.phase},${nonce},${payload},${now()})`.execute(tx)
        if (context) await writeContext(tx, identity, context)
        const cursor = await outbox.append(tx, identity, events)
        if (checkpoint.context !== null) await options.applyPreparedContext?.(tx, identity, checkpoint.context)
        await options.persistPrivateContext?.(tx, identity, checkpoint, null)
        return cursor
      })
      remember(checkpoint, contextVersion, token)
    },
    async commit(change) {
      const { identity, checkpoint, expectedVersion } = change
      assertRunCheckpoint(identity, checkpoint)
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0 || checkpoint.version !== expectedVersion + 1)
        throw new TypeError('Agent run checkpoint CAS 版本无效')
      const { owner, session, run } = sqliteAgentRunScope(identity)
      const previousCommit = latest?.version === expectedVersion && sameRunIdentity(latest.identity, identity) ? latest : undefined
      let previous: PreviousSqliteCheckpoint | null = null
      if (usesPreviousContext) {
        if (previousCommit) previous = previousCommit.metadata
        else {
          const row = await readRow(db, identity)
          if (!row) throw new RunStoreRejected('not_found')
          if (row.version !== expectedVersion) throw new RunStoreRejected('conflict')
          previous = checkpointMetadata(await decode(identity, row))
        }
      }
      const cachedContextVersion = previousCommit?.contextVersion
        ?? (readContext?.version === expectedVersion && sameRunIdentity(readContext.identity, identity) ? readContext.contextVersion : undefined)
      const { nonce, payload, context, contextVersion } = await encode(checkpoint,
        change.reuseCheckpointContext ? cachedContextVersion : undefined)
      const token = await transaction(async tx => {
        await assertLease(tx, identity, change.lease, now())
        const { rows: [current] } = await sql<Pick<CheckpointRow, 'status' | 'version' | 'sequence'>>`
          SELECT status,version,sequence FROM agent_run_checkpoints
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}`.execute(tx)
        if (!current) throw new RunStoreRejected('not_found')
        if (current.version !== expectedVersion) throw new RunStoreRejected('conflict')
        assertRunEventTransition(identity, current.sequence, checkpoint.sequence, change.events)
        if (change.interactionReceipt !== null)
          await sql`INSERT INTO agent_run_interaction_receipts(user_id,session_id,run_id,receipt)
            VALUES(${owner},${session},${run},${change.interactionReceipt})`.execute(tx)
        const updated = await sql`UPDATE agent_run_checkpoints SET version=${checkpoint.version},sequence=${checkpoint.sequence},
          status=${checkpoint.status},phase=${checkpoint.phase},nonce=${nonce},payload=${payload},updated_at_ms=${now()}
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${run} AND version=${expectedVersion}
          RETURNING version`.execute(tx)
        if (!updated.rows.length) throw new RunStoreRejected('conflict')
        if (context) await writeContext(tx, identity, context)
        else if (contextVersion === undefined && (!previousCommit || previousCommit.contextVersion !== undefined))
          await sql`DELETE FROM desktop_agent_checkpoint_context
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}`.execute(tx)
        if (options.trackSubagentExecution && current.status === 'preparing' && checkpoint.status === 'running')
          await markSubagentExecutionRunning(tx, identity, new Date(now()).toISOString())
        if (checkpoint.status === 'completed')
          for (const wait of checkpoint.backgroundWaits ?? []) await registerBackgroundWait(tx, identity, wait)
        if (change.steeredInputKeys?.length)
          await pendingQueue.consumeSteered(tx, identity.ownerId, Number(identity.sessionId), run, change.steeredInputKeys,
            (messageId, ids) => claimDesktopChatAttachments(tx, identity.ownerId, messageId, ids, Number(identity.sessionId)))
        if (change.agentInboxWaiting === true) await sql`
          INSERT INTO agent_inbox_waits(owner_id,session_id,run_id) VALUES(${identity.ownerId},${identity.sessionId},${run})
          ON CONFLICT(owner_id,session_id,run_id) DO NOTHING`.execute(tx)
        else if (change.agentInboxWaiting === false) await sql`DELETE FROM agent_inbox_waits
          WHERE owner_id=${identity.ownerId} AND session_id=${identity.sessionId} AND run_id=${run}`.execute(tx)
        if (change.subagentWaitChildId === null) await sql`DELETE FROM agent_subagent_waits
          WHERE owner_id=${identity.ownerId} AND parent_session_id=${identity.sessionId} AND parent_run_id=${run}`.execute(tx)
        else if (change.subagentWaitChildId !== undefined) await sql`
          INSERT INTO agent_subagent_waits(owner_id,parent_session_id,parent_run_id,child_id)
          VALUES(${identity.ownerId},${identity.sessionId},${run},${change.subagentWaitChildId})
          ON CONFLICT(owner_id,parent_session_id,parent_run_id) DO UPDATE SET child_id=excluded.child_id`.execute(tx)
        for (const childId of new Set(change.subagentFinalIds ?? []))
          if (!await deliveries.markConsumed(tx, identity, childId, checkpoint.version))
            throw new RunStoreRejected('conflict')
        const messages = [...new Set(change.inboxMessageIds ?? [])]
        if (messages.length) {
          const consumed = await sql`UPDATE agent_inbox_messages SET consumed_checkpoint_version=${checkpoint.version}
            WHERE owner_id=${identity.ownerId} AND recipient_session_id=${identity.sessionId}
              AND message_id IN (${sql.join(messages)}) AND consumed_checkpoint_version IS NULL RETURNING message_id`.execute(tx)
          if (consumed.rows.length !== messages.length) throw new RunStoreRejected('conflict')
        }
        const terminal = change.subagentTerminalDelivery
        if (terminal && !await deliveries.commitTerminal(tx, identity, terminal.parent, terminal.outcome))
          throw new RunStoreRejected('conflict')
        const cursor = await outbox.append(tx, identity, change.events, change.displayTextOffset, previousCommit?.token)
        let retainContinuation = false
        if (previous) {
          if (!previous.hasContext && checkpoint.context !== null)
            await options.applyPreparedContext?.(tx, identity, checkpoint.context)
          retainContinuation = await options.persistPrivateContext?.(tx, identity, checkpoint, previous) === true
        }
        if (change.history !== null) await options.writeHistory(tx, identity, change.history, checkpoint)
        if (terminalRunStates.has(checkpoint.status)) {
          if (!retainContinuation) await sql`DELETE FROM desktop_agent_continuations
            WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}`.execute(tx)
          await sql`UPDATE agent_sessions SET active_run_id=NULL,execution_state='idle'
            WHERE id=${session} AND user_id=${owner} AND active_run_id=${run}`.execute(tx)
        }
        return cursor
      })
      remember(checkpoint, contextVersion, token)
      if (change.subagentWaitChildId && checkpoint.subagentWaitDeadline != null)
        options.onSubagentWaitCommitted?.(identity, checkpoint.subagentWaitDeadline)
      if (checkpoint.status === 'completed' && checkpoint.backgroundWaits?.length && options.onSubagentDeliveryCommitted) {
        try { await options.onSubagentDeliveryCommitted(identity) }
        catch { /* 后台等待记录已提交，可在启动时恢复。 */ }
      }
      if (change.subagentTerminalDelivery && options.onSubagentDeliveryCommitted) {
        try { await options.onSubagentDeliveryCommitted(change.subagentTerminalDelivery.parent) }
        catch { /* 持久等待由本机恢复流程补查。 */ }
      }
    },
    pendingEvents: outbox.pending,
    readEventsAfter: outbox.readAfter,
    iterateEventsAfter: outbox.iterateAfter,
    async acknowledgeEvents(identity, ids) {
      const { owner, session, run } = sqliteAgentRunScope(identity)
      const unique = [...new Set(ids)]
      for (let offset = 0; offset < unique.length; offset += 256) {
        await sql`UPDATE agent_run_events SET acknowledged=1
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}
            AND event_id IN (${sql.join(unique.slice(offset, offset + 256))})`.execute(db)
      }
    },
  }
}

/** 同一会话只允许一个写入者，过期或释放后接任会推进 fence。 */
export function createSqliteAgentRunLeasePort(
  db: Kysely<Database>,
  options: { now?: () => number; ttlMs?: number; renewIntervalMs?: number } = {},
): LeasePort {
  const now = options.now ?? Date.now
  const ttlMs = options.ttlMs ?? 30_000
  const renewIntervalMs = options.renewIntervalMs ?? Math.floor(ttlMs / 3)
  if (!Number.isSafeInteger(ttlMs) || !Number.isSafeInteger(renewIntervalMs) || renewIntervalMs < 10 || renewIntervalMs >= ttlMs)
    throw new RangeError('Agent run 租约时间配置无效')
  const timers = new Map<string, ReturnType<typeof setTimeout>>()

  function update(conn: Kysely<Database>, identity: RunIdentity, lease: Lease, expiresAt: number, minimumExpiry: number) {
    const { owner, session, run } = sqliteAgentRunScope(identity)
    return sql`UPDATE agent_run_leases SET expires_at_ms=MAX(expires_at_ms,${expiresAt})
      WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}
        AND token=${lease.token} AND fence=${lease.fence} AND expires_at_ms > ${minimumExpiry}
        AND EXISTS(SELECT 1 FROM agent_sessions
          WHERE user_id=${owner} AND id=${session} AND active_run_id=${run} AND execution_state='running')
      RETURNING fence`.execute(conn)
  }

  function renew(identity: RunIdentity, lease: Lease, expiresAt: number) {
    const timer = setTimeout(() => {
      const at = now()
      const nextExpiry = at + ttlMs
      void update(db, identity, lease, nextExpiry, at).then(result => {
        if (timers.get(lease.token) !== timer) return
        if (result.rows.length) renew(identity, lease, nextExpiry)
      }).catch((error: unknown) => {
        if (timers.get(lease.token) !== timer) return
        const code = error instanceof Error && 'code' in error ? error.code : null
        // SQLite 短暂争用可在旧租约到期前重试，续期语句仍校验原 token 和 fence。
        if ((code === 'SQLITE_BUSY' || code === 'SQLITE_LOCKED') && now() + renewIntervalMs < expiresAt)
          renew(identity, lease, expiresAt)
      })
    }, renewIntervalMs)
    timer.unref()
    timers.set(lease.token, timer)
  }

  return {
    async acquire(identity) {
      const { owner, session, run } = sqliteAgentRunScope(identity)
      const token = randomUUID()
      const at = now()
      const row = await db.transaction().execute(async tx => {
        const { rows } = await sql<{ fence: number }>`
          INSERT INTO agent_run_leases(user_id,session_id,run_id,token,fence,expires_at_ms)
          SELECT user_id,id,${run},${token},1,${at + ttlMs}
          FROM agent_sessions WHERE id=${session} AND user_id=${owner} AND execution_state<>'baseline_updating'
            AND NOT EXISTS(SELECT 1 FROM agent_run_controls WHERE user_id=${owner} AND session_id=${session}
              AND run_id=${run} AND startup_failed=1)
          ON CONFLICT(user_id,session_id) DO UPDATE SET run_id=excluded.run_id,token=excluded.token,
            fence=agent_run_leases.fence+1,expires_at_ms=excluded.expires_at_ms
          WHERE agent_run_leases.expires_at_ms <= ${at}
            OR EXISTS(SELECT 1 FROM agent_run_checkpoints c WHERE c.user_id=${owner} AND c.session_id=${session}
              AND c.run_id=agent_run_leases.run_id AND c.status IN (${sql.join([...terminalRunStates].map(status => sql`${status}`))}))
          RETURNING fence`.execute(tx)
        if (!rows.length) return null
        // 会话归属跟随正在执行的运行：等待子代理的运行已经归还会话。
        // 只有严格空闲或已经属于本运行的会话可以被接管，
        // 否则会抢走刚被准入但还没开始执行的新运行。
        const occupied = await sql`UPDATE agent_sessions SET execution_state='running',active_run_id=${run}
          WHERE id=${session} AND user_id=${owner} AND (active_run_id IS NULL OR active_run_id=${run})
          RETURNING id`.execute(tx)
        if (!occupied.rows.length) throw new AgentSessionOccupiedError()
        return rows[0]!
      }).catch(error => {
        if (error instanceof AgentSessionOccupiedError) return null
        throw error
      })
      if (!row) return null
      if (!Number.isSafeInteger(row.fence)) throw new RangeError('Agent run fencing 序号超出安全范围')
      const lease = { token, fence: row.fence }
      renew(identity, lease, at + ttlMs)
      return lease
    },
    async assert(identity, lease) {
      try {
        await assertLease(db, identity, lease, now())
      } catch (error) {
        if (!(error instanceof RunStoreRejected) || error.code !== 'lease_lost' || !timers.has(lease.token)) throw error
        // 定时续租可能晚于工具回执。仅在同一个本机持有者尚未被接管或撤销时原子续期。
        const expiry = await db.transaction().execute(async tx => {
          if (!timers.has(lease.token)) return null
          const nextExpiry = now() + ttlMs
          const renewed = await update(tx, identity, lease, nextExpiry, 0)
          return renewed.rows.length ? nextExpiry : null
        })
        const timer = timers.get(lease.token)
        if (expiry === null || !timer) throw error
        clearTimeout(timer)
        renew(identity, lease, expiry)
      }
    },
    async release(identity, lease) {
      const timer = timers.get(lease.token)
      if (timer) clearTimeout(timer)
      timers.delete(lease.token)
      const { owner, session, run } = sqliteAgentRunScope(identity)
      // 等用户选择时只释放租约。后台 Agent 等待才让出会话，允许发送下一条消息。
      await db.transaction().execute(async tx => {
        const released = await sql`UPDATE agent_run_leases SET expires_at_ms=0
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${run}
            AND token=${lease.token} AND fence=${lease.fence} RETURNING run_id`.execute(tx)
        if (!released.rows.length) return
        await sql`UPDATE agent_sessions SET
          execution_state=CASE WHEN execution_state='baseline_updating' THEN execution_state ELSE 'idle' END,
          active_run_id=NULL
          WHERE id=${session} AND user_id=${owner} AND active_run_id=${run}
            AND NOT EXISTS(SELECT 1 FROM agent_run_checkpoints c
              WHERE c.user_id=${owner} AND c.session_id=${session} AND c.run_id=${run}
                AND (c.status IN ('preparing','running') OR (c.status='waiting'
                  AND NOT EXISTS (SELECT 1 FROM agent_subagent_waits w WHERE w.owner_id=${identity.ownerId}
                    AND w.parent_session_id=${identity.sessionId} AND w.parent_run_id=${run})
                  AND NOT EXISTS (SELECT 1 FROM agent_inbox_waits w WHERE w.owner_id=${identity.ownerId}
                    AND w.session_id=${identity.sessionId} AND w.run_id=${run}))))`.execute(tx)
      })
    },
  }
}
