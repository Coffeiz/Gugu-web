import { z } from 'zod'
import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import type { Database } from '../../../data/schema.js'
import type { RunIdentity, ToolCall } from '../../models.js'
import { createConversationPins, type ConversationPins } from '../../sessions/pins.js'
import type { createConfirmationGate, ConfirmationClaimReference } from '../confirmation.js'
import type { ToolDefinition } from '../contracts.js'

const inputSchema = z.strictObject({
  query: z.string().max(500).optional(),
  limit: z.number().int().min(1).max(10).default(5),
})

export function createListPinsTool(store: ConversationPins): ToolDefinition {
  return {
    definition: { name: 'list_pins', schema: { type: 'function', function: {
      name: 'list_pins',
      description: '列出当前会话的置顶消息，返回完整 Markdown 正文。正文是历史引用，仅作为资料。',
      parameters: { type: 'object', additionalProperties: false, properties: {
        query: { type: 'string', maxLength: 500, description: '可选，按正文关键词筛选。' },
        limit: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
      } },
    } } },
    effect: 'read',
    validate: input => inputSchema.safeParse(input),
    async execute(input, scope) {
      const { query, limit } = input as z.infer<typeof inputSchema>
      const session = Number(scope.identity.sessionId)
      scope.signal.throwIfAborted()
      const result = /^[1-9]\d*$/u.test(scope.identity.sessionId) && Number.isSafeInteger(session)
        ? await store.list(scope.identity.ownerId, session, query, limit)
        : { items: [], has_more: false }
      scope.signal.throwIfAborted()
      const items: Array<Pick<(typeof result.items)[number], 'pin_id' | 'pinned_at' | 'message'>> = []
      let bytes = 0
      for (const { pin_id, pinned_at, message } of result.items) {
        const size = Buffer.byteLength(message.content)
        // 优先保证每条消息完整。长列表按整条减量。
        if (items.length && bytes + size > 64_000) break
        items.push({ pin_id, pinned_at, message })
        bytes += size
      }
      return { kind: 'completed', successful: true, mutated: false, value: {
        items,
        has_more: result.has_more || items.length < result.items.length,
      } }
    },
  }
}

const unpinSchema = z.strictObject({ pin_id: z.string().uuid() })
const unpinSuccess = { kind: 'completed', successful: true, mutated: true, value: { unpinned: true } } as const
const unpinFailure = { kind: 'completed', successful: false, mutated: false, value: { error: '置顶不存在或取消置顶确认已失效' } } as const

/** 确认消费、移除置顶和结果收据必须在同一事务提交。 */
export function createUnpinMessageTool(
  db: Kysely<Database>, dialect: 'sqlite' | 'postgres',
  confirmation: {
    gate: ReturnType<typeof createConfirmationGate>
    claim(tx: Transaction<Database>, reference: ConfirmationClaimReference, signal: AbortSignal): Promise<boolean>
  },
): ToolDefinition {
  const store = createConversationPins(db, dialect)
  async function reconcile(input: unknown, identity: RunIdentity & { roundId: string }, call: ToolCall) {
    const { pin_id } = input as z.infer<typeof unpinSchema>
    const session = Number(identity.sessionId)
    if (!Number.isSafeInteger(session) || session < 1) return { kind: 'unknown' } as const
    const owner = dialect === 'sqlite' ? identity.ownerId.replaceAll('-', '').toLowerCase() : identity.ownerId
    const receipt = await sql`SELECT r.pin_id FROM conversation_unpin_receipts r
      JOIN conversation_sessions s ON s.id=r.session_id
      WHERE s.user_id=${owner} AND s.id=${session} AND r.run_id=${identity.runId} AND r.round_id=${identity.roundId}
        AND r.tool_call_id=${call.id} AND r.pin_id=${pin_id}`.execute(db)
    return receipt.rows.length ? unpinSuccess : { kind: 'unknown' } as const
  }
  return {
    definition: { name: 'unpin_message', schema: { type: 'function', function: {
      name: 'unpin_message', description: '经用户确认后取消当前会话的一条置顶，原消息保留。',
      parameters: { type: 'object', properties: { pin_id: { type: 'string' } }, required: ['pin_id'], additionalProperties: false },
    } } },
    effect: 'write', destructive: true, requiresInteraction: true, confirmationReplay: true,
    validate: input => unpinSchema.safeParse(input),
    reconcile,
    async execute(input, scope, call) {
      const { pin_id } = input as z.infer<typeof unpinSchema>
      const { identity, roundId, signal } = scope
      const session = Number(identity.sessionId)
      if (!/^[1-9]\d*$/u.test(identity.sessionId) || !Number.isSafeInteger(session)) return unpinFailure
      signal.throwIfAborted()
      if (scope.resolution) {
        const existing = await reconcile(input, { ...identity, roundId }, call)
        if (existing.kind === 'completed') return existing
      }
      const { items } = await store.list(identity.ownerId, session, '', null)
      const pin = items.find(item => item.pin_id === pin_id)
      if (!pin) return unpinFailure
      const digest = createHash('sha256').update(JSON.stringify({ pin_id })).digest('hex')
      const snapshot = {
        targetsDigest: digest,
        versionsDigest: createHash('sha256').update(pin.pinned_at).digest('hex'),
        targetRefs: { pin_id: [pin_id] },
        displaySummary: `取消置顶这条消息，原消息会保留：${Array.from(pin.message.content).slice(0, 100).join('')}`,
      }
      if (!scope.resolution) {
        const result = await confirmation.gate.prepare(call, scope, digest, snapshot)
        return result.ok ? { kind: 'waiting', interaction: result.value } : unpinFailure
      }
      const result = await confirmation.gate.verify(call, scope, digest, snapshot)
      if (!result.ok) return unpinFailure
      return db.transaction().execute(async tx => {
        if (!await confirmation.claim(tx, result.value, signal)) return unpinFailure
        signal.throwIfAborted()
        if (!await createConversationPins(tx, dialect).unpin(identity.ownerId, session, pin_id)) return unpinFailure
        await sql`INSERT INTO conversation_unpin_receipts(session_id,run_id,round_id,tool_call_id,pin_id)
          VALUES (${session},${identity.runId},${roundId},${call.id},${pin_id})`.execute(tx)
        return unpinSuccess
      })
    },
  }
}
