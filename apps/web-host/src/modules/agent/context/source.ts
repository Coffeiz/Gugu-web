import { backgroundWaitAnchorKind, createCanonicalSourceLoader } from '@gugu/core/agent'
import type { AgentObservationPort, ContextSourcePorts, CurrentTurnSources, Json, RunIdentity, SessionSnapshotState } from '@gugu/core/agent'
import type { Pool } from 'pg'
import { createPostgresCanonicalHistoryReader } from '../chat/canonical.js'
import { withAgentHistoryReferences } from './history.js'

interface SnapshotRow {
  context_epoch: number; session_context: Record<string, Json> | null; snapshot_hash: string | null
  session_info_hash: string | null; snapshot_expires_at: Date | string | null; baseline_message_seq: string | number
}
export interface OwnedCurrentMessage {
  id: string; content: string; contentJson: unknown; files: unknown; references: unknown
}
function valid(identity: RunIdentity) {
  if (!identity.ownerId || !identity.runId || !/^[1-9]\d*$/.test(identity.sessionId) || !Number.isSafeInteger(Number(identity.sessionId))) throw new TypeError('运行身份无效')
}

/** 快照查询只访问当前 owner 的会话；数据损坏不可伪装为空快照。 */
export function createPostgresSnapshotReader(pool: Pick<Pool, 'query'>): ContextSourcePorts['readSnapshot'] {
  return async (identity, signal) => {
    valid(identity); signal?.throwIfAborted()
    const result = await pool.query<SnapshotRow>(`SELECT context_epoch,session_context,snapshot_hash,session_info_hash,snapshot_expires_at,baseline_message_seq
      FROM conversation_sessions WHERE user_id=$1 AND id=$2`, [identity.ownerId, identity.sessionId])
    signal?.throwIfAborted()
    const row = result.rows[0]
    if (!row) return null
    const baseline = Number(row.baseline_message_seq), epoch = Number(row.context_epoch)
    const expires = row.snapshot_expires_at === null ? null : new Date(row.snapshot_expires_at).getTime()
    if (!Number.isSafeInteger(baseline) || baseline < 0 || !Number.isSafeInteger(epoch) || epoch < 0 || (expires !== null && !Number.isFinite(expires))) throw new Error('会话快照无效')
    return { ownerId: identity.ownerId, sessionId: identity.sessionId, contextEpoch: epoch, context: row.session_context, snapshotHash: row.snapshot_hash, sessionInfoHash: row.session_info_hash, snapshotExpiresAt: expires, baselineMessageSeq: baseline } satisfies SessionSnapshotState
  }
}

/** 持久化消息锚点由 Host 传入；附件、引用仍由显式授权的适配器解析。 */
export function createPostgresCurrentTurnReader(pool: Pick<Pool, 'query'>, messageId: string, materialize: (identity: RunIdentity, message: OwnedCurrentMessage, signal?: AbortSignal) => Promise<CurrentTurnSources>): ContextSourcePorts['currentTurn'] {
  if (!/^[1-9]\d*$/.test(messageId) || !Number.isSafeInteger(Number(messageId))) throw new TypeError('消息锚点无效')
  return async (identity, signal) => {
    valid(identity); signal?.throwIfAborted()
    const result = await pool.query<{ id: string; role: string; content: string; content_json: unknown; files: unknown; references_json: unknown; created_at: string | null }>(`SELECT m.id::text,m.role,m.content,m.content_json,m.files,m.references_json,m.created_at::text
      FROM conversation_messages m JOIN conversation_sessions s ON s.id=m.session_id
      WHERE s.user_id=$1 AND s.id=$2 AND m.id=$3
        AND (m.role='user' OR (m.role='system' AND m.run_id=$4 AND m.content_json->>'kind'=$5))`,
    [identity.ownerId, identity.sessionId, messageId, identity.runId, backgroundWaitAnchorKind])
    signal?.throwIfAborted()
    const row = result.rows[0]
    if (!row) throw new Error('运行消息锚点不存在')
    if (row.role === 'system') return { extraReminder: '处理本轮收到的子任务等待回执和结果，并在需要时向用户汇报。' }
    const current = await materialize(identity, { id: row.id, content: row.content, contentJson: row.content_json, files: row.files, references: row.references_json }, signal)
    const users = current.currentUsers?.length ? current.currentUsers : current.currentUser ? [current.currentUser] : []
    if (current.currentUser && current.currentUsers?.length || !users.length || users.at(-1)?.persistedMessageId !== messageId
      || users.some(user => !user.persistedMessageId) || new Set(users.map(user => user.persistedMessageId)).size !== users.length)
      throw new Error('用户消息锚点不一致')
    const messageTimestamp = row.created_at
    if (!messageTimestamp) return current
    if (current.currentUser) return {
      ...current, currentUser: { ...current.currentUser, messageTimestamp },
    }
    return {
      ...current,
      currentUsers: users.map(user => user.persistedMessageId === messageId
        ? { ...user, messageTimestamp } : user),
    }
  }
}

/** 不提供业务源或附件读取的空实现；缺失端口时不能装配生产上下文。 */
export function createWebAgentSourceLoader(pool: Pick<Pool, 'query' | 'connect'>, ports: Omit<ContextSourcePorts, 'readSnapshot' | 'historyReader'>, observation?: AgentObservationPort, storageRoot?: string) {
  return createCanonicalSourceLoader({ ...ports, readSnapshot: createPostgresSnapshotReader(pool), historyReader: withAgentHistoryReferences(pool, createPostgresCanonicalHistoryReader(pool), storageRoot) }, observation)
}
