import { sql, type Kysely } from 'kysely'
import type { Database } from '../../data/schema.js'
import type { RunIdentity } from '../models.js'
import { assertRunIdentity } from '../run/codec.js'

export type BackgroundWait = { readonly shell: true; readonly toolCallId: string } | {
  readonly toolCallId: string
  readonly childParentRunId: string
  readonly childId: string
  readonly deadlineMs: number | null
}

/** 与父 Run 终态在同一事务登记，重放时保留原期限。 */
export async function registerBackgroundWait(tx: Kysely<Database>, parent: RunIdentity, wait: BackgroundWait) {
  assertRunIdentity(parent)
  if ('shell' in wait) {
    // 终态和登记可能交错。包含刚完成的任务，是否唤醒以未消费的原始回执为准。
    await sql`INSERT INTO agent_shell_background_waits(task_id)
      SELECT id FROM agent_background_tasks
      WHERE user_id=${parent.ownerId} AND session_id=${parent.sessionId} AND run_id=${parent.runId}
      ON CONFLICT(task_id) DO NOTHING`.execute(tx)
    return
  }
  await sql`INSERT INTO agent_subagent_background_waits
    (owner_id,parent_session_id,waiting_run_id,tool_call_id,child_parent_run_id,child_id,deadline_ms)
    VALUES (${parent.ownerId},${parent.sessionId},${parent.runId},${wait.toolCallId},${wait.childParentRunId},${wait.childId},${wait.deadlineMs})
    ON CONFLICT (owner_id,parent_session_id,waiting_run_id,tool_call_id) DO NOTHING`.execute(tx)
}

const childDelivery = (field: 'status' | 'updated_at') => sql`(
  SELECT ${sql.ref('d.' + field)} FROM agent_subagent_deliveries d
  WHERE d.owner_id=agent_subagent_background_waits.owner_id
    AND d.parent_session_id=agent_subagent_background_waits.parent_session_id
    AND d.parent_run_id=agent_subagent_background_waits.child_parent_run_id
    AND d.child_id=agent_subagent_background_waits.child_id
)`
const childStatus = childDelivery('status')
const pending = sql`${childStatus} IN ('queued','running')`
type ChildStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled'

/** 列出可领取记录；共享完成与超时的就绪判定。 */
export async function readReadyBackgroundWaits(db: Kysely<Database>, ownerId: string | null, nowMs: number) {
  const { rows } = await sql<{ owner_id: string; parent_session_id: string; waiting_run_id: string; tool_call_id: string }>`
    SELECT owner_id,parent_session_id,waiting_run_id,tool_call_id FROM agent_subagent_background_waits
    WHERE resolution IS NULL AND (NOT ${pending} OR deadline_ms <= ${nowMs})
      ${ownerId === null ? sql`` : sql`AND owner_id=${ownerId}`}
    ORDER BY CASE WHEN deadline_ms IS NULL THEN 0 ELSE 1 END, deadline_ms, waiting_run_id, tool_call_id
    LIMIT 64
  `.execute(db)
  return rows.map(row => ({
    identity: { ownerId: row.owner_id, sessionId: row.parent_session_id, runId: row.waiting_run_id },
    toolCallId: row.tool_call_id,
  }))
}

/** 与唤醒入队在同一事务领取，失败回滚后仍可重试。 */
export async function claimBackgroundWait(tx: Kysely<Database>, parent: RunIdentity, toolCallId: string, nowMs: number) {
  assertRunIdentity(parent)
  const { rows } = await sql<{ child_id: string; status: ChildStatus; resolution: 'completed' | 'timeout'; deadline_ms: number | string | null; child_updated_at: string }>`
    UPDATE agent_subagent_background_waits
    SET resolution=CASE WHEN ${pending} THEN 'timeout' ELSE 'completed' END
    WHERE owner_id=${parent.ownerId} AND parent_session_id=${parent.sessionId}
      AND waiting_run_id=${parent.runId} AND tool_call_id=${toolCallId} AND resolution IS NULL
      AND (NOT ${pending} OR deadline_ms <= ${nowMs})
    RETURNING child_id,${childStatus} AS status,resolution,deadline_ms,${childDelivery('updated_at')} AS child_updated_at
  `.execute(tx)
  const result = rows[0]
  if (!result) return null
  let resolution = result.resolution
  if (resolution === 'completed' && result.deadline_ms !== null && Date.parse(result.child_updated_at) > Number(result.deadline_ms)) {
    // 恢复扫描可能同时看到到期和终态，按持久化的完成时间结算。
    await sql`UPDATE agent_subagent_background_waits SET resolution='timeout'
      WHERE owner_id=${parent.ownerId} AND parent_session_id=${parent.sessionId}
        AND waiting_run_id=${parent.runId} AND tool_call_id=${toolCallId}`.execute(tx)
    resolution = 'timeout'
  }
  return { child_id: result.child_id, status: result.status, resolution }
}

export interface BackgroundWaitWake {
  readonly identity: RunIdentity
  readonly toolCallId: string
  readonly childId: string
  readonly status: ChildStatus
  readonly timedOut: boolean
}

/** 宿主负责实际准入，等待领取与准入记录共用同一个事务。 */
export async function dispatchBackgroundWait(
  db: Kysely<Database>,
  entry: { identity: RunIdentity; toolCallId: string },
  nowMs: number,
  enqueue: (tx: Kysely<Database>, wake: BackgroundWaitWake) => Promise<void>,
): Promise<boolean> {
  return db.transaction().execute(async tx => {
    const result = await claimBackgroundWait(tx, entry.identity, entry.toolCallId, nowMs)
    if (!result) return false
    await enqueue(tx, {
      ...entry, childId: result.child_id, status: result.status, timedOut: result.resolution === 'timeout',
    })
    return true
  })
}

/** 将可领取的等待回执写入会话收件箱，返回实际入箱数量。 */
export async function flushBackgroundWaits(
  db: Kysely<Database>,
  ownerId: string | null,
  nowMs: number,
  enqueue: (tx: Kysely<Database>, wake: BackgroundWaitWake) => Promise<void>,
): Promise<number> {
  let count = 0
  for (const entry of await readReadyBackgroundWaits(db, ownerId, nowMs))
    if (await dispatchBackgroundWait(db, entry, nowMs, enqueue)) count++
  return count
}

/** 进程重启后从持久期限重建计时器。 */
export async function readNextBackgroundWaitDeadline(db: Kysely<Database>, ownerId: string | null) {
  const { rows: [row] } = await sql<{ deadline: number | string | null }>`
    SELECT MIN(deadline_ms) AS deadline FROM agent_subagent_background_waits
    WHERE resolution IS NULL ${ownerId === null ? sql`` : sql`AND owner_id=${ownerId}`}
  `.execute(db)
  return row?.deadline == null ? null : Number(row.deadline)
}

/** 待交付的回执和超时后到达的正文都可唤醒空闲会话。 */
export async function readBackgroundWakeCandidates(db: Kysely<Database>, ownerId: string | null, sessionId?: string, engine: 'sqlite' | 'postgres' = 'sqlite') {
  const { rows } = await sql<{ owner_id: string; session_id: string; run_id: string }>`
    WITH candidates AS (
    SELECT w.owner_id,w.parent_session_id AS session_id,w.waiting_run_id AS run_id
    FROM agent_subagent_background_waits w
    WHERE w.resolution IS NOT NULL
      ${ownerId === null ? sql`` : sql`AND w.owner_id=${ownerId}`}
      ${sessionId === undefined ? sql`` : sql`AND w.parent_session_id=${sessionId}`}
      AND (EXISTS (SELECT 1 FROM agent_inbox_messages m
        WHERE m.owner_id=w.owner_id AND m.recipient_session_id=w.parent_session_id
          AND m.recipient_run_id=w.waiting_run_id AND m.sender_session_id=m.recipient_session_id
          AND m.sender_run_id=m.recipient_run_id AND m.call_id=('background-wait:' || w.tool_call_id)
          AND m.consumed_checkpoint_version IS NULL)
        OR EXISTS (SELECT 1 FROM agent_subagent_deliveries d
          WHERE d.owner_id=w.owner_id AND d.parent_session_id=w.parent_session_id
            AND d.parent_run_id=w.child_parent_run_id AND d.child_id=w.child_id
            AND d.payload IS NOT NULL AND d.consumed_checkpoint_version IS NULL))
    UNION
    SELECT t.user_id AS owner_id,t.session_id,t.run_id FROM agent_shell_background_waits sw
    JOIN agent_background_tasks t ON t.id=sw.task_id
    JOIN agent_inbox_messages m ON m.owner_id=t.user_id AND m.recipient_session_id=t.session_id
      AND m.recipient_run_id=t.run_id AND m.sender_session_id=t.session_id AND m.sender_run_id=t.run_id
      AND m.call_id=('bg_task_done:' || t.id) AND m.consumed_checkpoint_version IS NULL
    WHERE 1=1
      ${ownerId === null ? sql`` : sql`AND t.user_id=${ownerId}`}
      ${sessionId === undefined ? sql`` : sql`AND t.session_id=${sessionId}`}
    )
    SELECT c.owner_id,c.session_id,min(c.run_id) AS run_id FROM candidates c
    JOIN agent_sessions s ON CAST(s.id AS text)=c.session_id
      AND replace(CAST(s.user_id AS text),'-','')=replace(c.owner_id,'-','')
    ${engine === 'postgres' ? sql`WHERE s.source='web' AND NOT EXISTS (
      SELECT 1 FROM agent_run_dispatch d WHERE d.user_id=s.user_id AND d.session_id=s.id
        AND d.state IN ('queued','selected'))` : sql``}
    GROUP BY c.owner_id,c.session_id,s.execution_state,s.active_run_id
    ORDER BY CASE WHEN s.execution_state='idle' AND s.active_run_id IS NULL THEN 0 ELSE 1 END,
      c.session_id,c.owner_id LIMIT 64
  `.execute(db)
  return rows.map(row => ({ ownerId: row.owner_id, sessionId: row.session_id, runId: row.run_id }))
}
