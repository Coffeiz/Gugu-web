import { randomUUID } from 'node:crypto'
import type { Pool } from 'pg'
import type { RunIdentity } from '@gugu/core/agent'
import type { SessionDirectoryPort, SessionSendGatePort } from '@gugu/core/tools'
import type { Database } from '@gugu/core/data'
import type { Kysely } from 'kysely'
import { enqueueAgentRunLocked, type RunModelPin } from '../run/dispatch.js'
import { agentRunTransactionQuery, registerAgentRunStartupLocked } from '../run/start.js'

const DEDUPE_MS = 600_000

type Receipt = { message_id: number; target_run_id: string }
type Sender = RunIdentity & { roundId: string }

export function createPostgresSessionDelivery(options: {
  pool: Pick<Pool, 'query'>
  db: Kysely<Database>
  dispatchSecret: string
  dispatchTtlSeconds: number
  pin(identity: RunIdentity): Promise<RunModelPin & { accessVersion: string }>
  notify(identity: RunIdentity): Promise<void>
  diagnose?(identity: RunIdentity, phase: string, error: unknown): void
}): { sessionSend: SessionSendGatePort; receipt: NonNullable<SessionDirectoryPort['receipt']> } {
  const { pool } = options
  const readReceipt = async (client: { query<T extends Record<string, unknown>>(text: string, values: unknown[]): Promise<{ rows: T[] }> }, sender: Sender, targetId: number, callId: string) =>
    (await client.query<Receipt>(`SELECT r.message_id,r.target_run_id FROM agent_session_send_receipts r
      JOIN agent_sessions s ON s.id=r.session_id
      WHERE s.user_id=$1 AND r.session_id=$2 AND r.run_id=$3 AND r.round_id=$4
        AND r.tool_call_id=$5 AND r.target_session_id=$6`,
    [sender.ownerId, Number(sender.sessionId), sender.runId, sender.roundId, callId, targetId])).rows[0]

  async function observe<T>(identity: RunIdentity, phase: () => string, work: () => Promise<T>): Promise<T> {
    try { return await work() }
    catch (error) {
      try { options.diagnose?.(identity, phase(), error) } catch { /* 诊断不得影响原始结果。 */ }
      throw error
    }
  }

  return {
    async receipt(sender, target, callId) {
      const row = await observe(sender, () => 'receipt_read', () => readReceipt(pool, sender, target.session_id, callId))
      return row ? { message_id: Number(row.message_id), run_id: row.target_run_id } : null
    },
    sessionSend: {
      async commit(sender, input, request, signal) {
        if (Number(sender.sessionId) === input.session_id) {
          signal.throwIfAborted()
          return { kind: 'completed', successful: false, mutated: false, value: { error: '不能向当前会话发送消息' } }
        }
        const identity = { ownerId: sender.ownerId, sessionId: String(input.session_id), runId: randomUUID() }
        const pin = await observe(sender, () => 'model_pin', () => options.pin(identity))
        let phase = 'transaction_begin'
        const result = await observe(sender, () => phase, () => options.db.transaction().execute(async tx => {
          phase = 'transaction_write'
          const readyToCommit = <T>(result: T): T => {
            phase = 'transaction_commit'
            return result
          }
          const client = agentRunTransactionQuery(tx)
          const callId = request.toolCallId
          const replay = () => readReceipt(client, sender, input.session_id, callId)
          const previous = await replay()
          if (previous) return readyToCommit({ message_id: Number(previous.message_id), dispatch: 'replayed' as const })
          const target = (await client.query<{ last_message_seq: string; title: string | null }>(`SELECT last_message_seq,title FROM agent_sessions
            WHERE id=$1 AND user_id=$2 AND (source IS NULL OR source='web') FOR UPDATE`, [input.session_id, sender.ownerId])).rows[0]
          if (!target) throw new Error('目标会话不可用或已变化')
          const duplicate = (await client.query<Receipt>(`SELECT r.message_id,r.target_run_id
            FROM agent_session_send_receipts r
            JOIN agent_messages m ON m.id=r.message_id AND m.session_id=r.target_session_id
            WHERE r.session_id=$1 AND r.target_session_id=$2 AND m.origin='agent' AND m.content=$3
              AND m.created_at > clock_timestamp() - ($4::bigint * interval '1 millisecond')
            ORDER BY m.created_at DESC LIMIT 1`, [Number(sender.sessionId), input.session_id, input.message, DEDUPE_MS])).rows[0]
          const saveReceipt = (messageId: number, runId: string, dispatch: string) => client.query(`INSERT INTO agent_session_send_receipts
            (session_id,run_id,round_id,tool_call_id,target_session_id,message_id,target_run_id,dispatch)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [Number(sender.sessionId), sender.runId, sender.roundId, callId, input.session_id, messageId, runId, dispatch])
          if (duplicate) {
            await saveReceipt(Number(duplicate.message_id), duplicate.target_run_id, 'replayed')
            return readyToCommit({ message_id: Number(duplicate.message_id), dispatch: 'replayed' as const })
          }
          const source = (await client.query<{ title: string | null; source: string | null; message_id: number | null }>(`SELECT s.title,s.source,
            (SELECT m.id FROM agent_messages m WHERE m.session_id=s.id AND m.run_id=$3 AND m.role='user'
              ORDER BY m.message_seq LIMIT 1) AS message_id
            FROM agent_sessions s WHERE s.id=$1 AND s.user_id=$2`, [Number(sender.sessionId), sender.ownerId, sender.runId])).rows[0]
          if (!source) throw new Error('来源会话不可用')
          const updated = await client.query<{ last_message_seq: string; sent_at: string | Date }>(`UPDATE agent_sessions
            SET last_message_seq=last_message_seq+1,updated_at=clock_timestamp() WHERE id=$1 AND user_id=$2
            RETURNING last_message_seq,updated_at AS sent_at`, [input.session_id, sender.ownerId])
          const { last_message_seq, sent_at } = updated.rows[0]!
          const content = [{ type: 'agent-message', from_session_id: Number(sender.sessionId),
            from_session_title: source.title, from_source: source.source, from_message_id: source.message_id, sent_at: new Date(sent_at).toISOString() },
          { type: 'text', text: input.message }]
          const inserted = await client.query<{ id: number }>(`INSERT INTO agent_messages
            (session_id,message_seq,role,content,content_json,run_id,created_at,sent_at,origin)
            VALUES ($1,$2,'user',$3,$4,$5,$6,$6,'agent') RETURNING id`,
          [input.session_id, last_message_seq, input.message, JSON.stringify(content), identity.runId, sent_at])
          const messageId = Number(inserted.rows[0]?.id)
          if (!Number.isSafeInteger(messageId) || messageId < 1 || !await registerAgentRunStartupLocked(client, identity))
            throw new Error('无法登记目标会话运行')
          await enqueueAgentRunLocked(client, options.dispatchSecret, identity, {
            v: 2, source: 'web', userMessageId: messageId, locale: null, origin: null, accessVersion: pin.accessVersion,
            model: { modelIdentity: pin.modelIdentity, accessScopeHash: pin.accessScopeHash },
          }, options.dispatchTtlSeconds)
          const state = await client.query<{ state: string }>('SELECT state FROM agent_run_dispatch WHERE user_id=$1 AND session_id=$2 AND run_id=$3',
            [identity.ownerId, input.session_id, identity.runId])
          const dispatch = state.rows[0]?.state === 'queued' ? 'queued' as const : 'started' as const
          await saveReceipt(messageId, identity.runId, dispatch)
          return readyToCommit({ message_id: messageId, dispatch })
        }))
        if (result.dispatch !== 'replayed') await observe(sender, () => 'notify', () => options.notify(identity))
        return { kind: 'completed', successful: true, mutated: result.dispatch !== 'replayed',
          value: { target_session_id: input.session_id, ...result } }
      },
    },
  }
}
