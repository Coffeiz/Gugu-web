import { desktopSessionDeliveryTarget } from '#core-source/agent/sessions/session-tools.js'
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { CoreError, dataContext } from '#core-source/contracts/index.js'
import { databaseTime, nowUtc } from '#core-source/data/codec.js'
import type { SqlDataRuntime } from '#core-source/data/runtime.js'
import { describeSessionSendTarget, type ConversationSessionsPort, type SessionSendGatePort } from '#core-source/agent/tools/conversations/sessions.js'

export function createDesktopSessionDelivery(db: SqlDataRuntime['db'],
  wake: () => void,
): { receipt: NonNullable<ConversationSessionsPort['receipt']>; sessionSend: SessionSendGatePort } {
  const find: NonNullable<ConversationSessionsPort['receipt']> = async (sender, target, callId) => {
    const owner = dataContext(sender.ownerId).ownerId.replaceAll('-', '')
    const { rows: [row] } = await sql<{ message_id: number; target_run_id: string }>`SELECT r.message_id,r.target_run_id
      FROM conversation_session_send_receipts r JOIN conversation_sessions s ON s.id=r.session_id
      WHERE s.user_id=${owner} AND r.session_id=${sender.sessionId} AND r.run_id=${sender.runId}
        AND r.round_id=${sender.roundId} AND r.tool_call_id=${callId} AND r.target_session_id=${target.session_id}`.execute(db)
    return row ? { message_id: row.message_id, run_id: row.target_run_id } : null
  }
  const sessionSend: SessionSendGatePort = {
    async commit(sender, input, request, signal) {
      const owner = dataContext(sender.ownerId).ownerId.replaceAll('-', '')
      signal.throwIfAborted()
      const targetId = input.session_id
      const toolCallId = request.toolCallId
      if (Number(sender.sessionId) === targetId)
        return { kind: 'completed', successful: false, mutated: false, value: { error: '不能向当前会话发送消息' } }
      const result = await db.transaction().execute(async tx => {
        const { rows: [target] } = await sql<{ title: string | null; seq: number }>`SELECT s.title,
          max(s.last_message_seq,coalesce((SELECT max(m.conversation_seq) FROM conversation_messages m WHERE m.session_id=s.id),0)) AS seq
          FROM conversation_sessions s WHERE s.id=${targetId} AND s.user_id=${owner} AND ${desktopSessionDeliveryTarget}`.execute(tx)
        const current = target && describeSessionSendTarget(input, { session_id: targetId, title: target.title || '未命名对话', source: null })
        if (!target || !current) throw new CoreError('conflict', '目标会话不可用或已变化')
        const { rows: [source] } = await sql<{ title: string | null; source: string | null; message_id: number | null }>`
          SELECT s.title,s.source,(SELECT user_message_id FROM agent_run_admissions a WHERE a.user_id=s.user_id
            AND a.session_id=s.id AND a.run_id=${sender.runId}) AS message_id
          FROM conversation_sessions s WHERE s.id=${sender.sessionId} AND s.user_id=${owner}`.execute(tx)
        if (!source) throw new CoreError('conflict', '来源会话不可用')
        const { rows: [duplicate] } = await sql<{ message_id: number; run_id: string }>`
          SELECT m.id AS message_id,r.target_run_id AS run_id FROM conversation_session_send_receipts r
          JOIN conversation_messages m ON m.id=r.message_id AND m.session_id=r.target_session_id
          WHERE r.session_id=${sender.sessionId} AND r.target_session_id=${targetId} AND m.origin='agent'
            AND m.content=${input.message} AND julianday(m.created_at)>julianday('now','-10 minutes')
          ORDER BY m.id DESC LIMIT 1`.execute(tx)
        let messageId = duplicate?.message_id
        const runId = duplicate?.run_id ?? randomUUID()
        if (!duplicate) {
          const now = nowUtc()
          const timestamp = databaseTime(now, 'sqlite')
          const content = JSON.stringify([{ type: 'agent-message', from_session_id: Number(sender.sessionId),
            from_session_title: source.title, from_source: source.source, from_message_id: source.message_id, sent_at: now },
          { type: 'text', text: input.message }])
          const inserted = await sql<{ id: number }>`INSERT INTO conversation_messages
            (session_id,conversation_seq,role,content,content_json,origin,run_id,created_at,sent_at)
            VALUES(${targetId},${target.seq + 1},'user',${input.message},${content},'agent',${runId},${timestamp},${timestamp})
            RETURNING id`.execute(tx)
          messageId = inserted.rows[0]!.id
          await sql`UPDATE conversation_sessions SET last_message_seq=${target.seq + 1},updated_at=${timestamp}
            WHERE id=${targetId} AND user_id=${owner}`.execute(tx)
        }
        const dispatch = duplicate ? 'replayed' as const : 'queued' as const
        await sql`INSERT INTO conversation_session_send_receipts
          (session_id,run_id,round_id,tool_call_id,target_session_id,message_id,target_run_id,dispatch)
          VALUES(${sender.sessionId},${sender.runId},${sender.roundId},${toolCallId},${targetId},${messageId},${runId},${dispatch})`.execute(tx)
        return { target_session_id: targetId, message_id: messageId, dispatch }
      })
      if (result.dispatch === 'queued') wake()
      return { kind: 'completed', successful: true, mutated: result.dispatch === 'queued', value: result }
    },
  }
  return { receipt: find, sessionSend }
}
