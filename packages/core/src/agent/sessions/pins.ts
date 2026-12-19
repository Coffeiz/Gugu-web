import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { CoreError } from '../../contracts/error.js'
import type { Database } from '../../data/schema.js'

export const conversationPinCommand = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('list') }),
  z.strictObject({ operation: z.literal('pin'), messageId: z.number().int().positive(), eventId: z.string().min(1).max(256).optional() }),
  z.strictObject({ operation: z.literal('unpin'), pinId: z.string().uuid() }),
])
export type ConversationPinCommand = z.infer<typeof conversationPinCommand>

export interface ConversationPin {
  pin_id: string
  message_id: number
  event_id: string
  pinned_at: string
  message: { role: 'assistant' | 'user'; created_at: string; content: string; source?: 'agent' }
}

export function createConversationPins(db: Kysely<Database>, dialect: 'sqlite' | 'postgres') {
  const ownerKey = (owner: string) => dialect === 'sqlite' ? owner.replaceAll('-', '').toLowerCase() : owner
  type Row = {
    pin_id: string; message_id: number; event_id: string; pinned_at: string
    created_at: Date | string; content: string; role: string; is_display_body: boolean | number; display_timeline: unknown
    origin: string | null
  }
  const messageColumns = sql`m.created_at, m.content, m.role, m.origin, (m.content_json IS NULL) AS is_display_body, m.display_timeline`
  function text(row: Omit<Row, 'pin_id' | 'pinned_at' | 'message_id'>): ConversationPin['message'] | null {
    const created_at = row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
    if (!row.event_id) {
      const visible = row.role === 'user'
        || (row.role === 'assistant' && row.is_display_body && row.display_timeline == null)
      if (visible && (row.role === 'user' || row.role === 'assistant') && row.content?.trim()) {
        // agent 来源的消息在库里以 user 角色落库（接收方视角），置顶列表要按来源标注，
        // 否则会被读成"我发的消息"。
        if (row.origin === 'agent') return { role: 'assistant', created_at, content: row.content, source: 'agent' }
        return { role: row.role, created_at, content: row.content }
      }
      return null
    }
    let timeline = row.display_timeline
    if (dialect === 'sqlite' && typeof timeline === 'string') {
      try { timeline = JSON.parse(timeline) } catch { return null }
    }
    const item = Array.isArray(timeline) ? timeline.find(entry => entry?.kind === 'assistant' && entry.eventId === row.event_id) : null
    return typeof item?.text === 'string' && item.text.trim()
      ? { role: 'assistant' as const, created_at: typeof item.createdAt === 'string' ? item.createdAt : created_at, content: item.text as string }
      : null
  }
  return {
    async list(owner: string, session: number, query = '', limit: number | null = 5): Promise<{ items: ConversationPin[]; has_more: boolean }> {
      const match = query.trim().toLowerCase()
      const { rows } = await sql<Row>`SELECT p.id AS pin_id, m.id AS message_id, p.event_id, p.pinned_at, ${messageColumns}
        FROM conversation_pins p JOIN conversation_sessions s ON s.id=p.session_id
        JOIN conversation_messages m ON m.id=p.message_id AND m.session_id=s.id
        WHERE s.user_id=${ownerKey(owner)} AND s.id=${session}
        ORDER BY p.pinned_at DESC,p.id DESC`.execute(db)
      const items: ConversationPin[] = []
      for (const row of rows) {
        const message = text(row)
        if (!message || (match && !message.content.toLowerCase().includes(match))) continue
        if (limit !== null && items.length === limit) return { items, has_more: true }
        items.push({ pin_id: row.pin_id, message_id: Number(row.message_id), event_id: row.event_id, pinned_at: row.pinned_at, message })
      }
      return { items, has_more: false }
    },
    async pin(owner: string, session: number, message: number, eventId = ''): Promise<void> {
      const { rows: [row] } = await sql<Row>`SELECT ${messageColumns}, ${eventId} AS event_id
        FROM conversation_sessions s JOIN conversation_messages m ON m.session_id=s.id
        WHERE s.user_id=${ownerKey(owner)} AND s.id=${session} AND m.id=${message}`.execute(db)
      if (!row || !text(row)) throw new CoreError('not_found', '消息不存在')
      await sql`INSERT INTO conversation_pins(id,session_id,message_id,event_id,pinned_at)
        SELECT ${randomUUID()},s.id,m.id,${eventId},${new Date().toISOString()}
        FROM conversation_sessions s JOIN conversation_messages m ON m.session_id=s.id
        WHERE s.user_id=${ownerKey(owner)} AND s.id=${session} AND m.id=${message}
        ON CONFLICT(message_id,event_id) DO NOTHING`.execute(db)
    },
    async unpin(owner: string, session: number, pin: string): Promise<boolean> {
      const result = await sql`DELETE FROM conversation_pins
        WHERE id=${pin} AND session_id IN (SELECT id FROM conversation_sessions WHERE id=${session} AND user_id=${ownerKey(owner)})`.execute(db)
      return Boolean(result.numAffectedRows)
    },
  }
}
export type ConversationPins = ReturnType<typeof createConversationPins>

export async function applyConversationPinCommand(store: ConversationPins, owner: string, session: number, input: unknown) {
  const command = conversationPinCommand.safeParse(input)
  if (!command.success || !Number.isSafeInteger(session) || session < 1)
    throw new CoreError('invalid_request', '置顶请求无效')
  if (command.data.operation === 'pin') await store.pin(owner, session, command.data.messageId, command.data.eventId)
  else if (command.data.operation === 'unpin') {
    if (!await store.unpin(owner, session, command.data.pinId)) throw new CoreError('not_found', '置顶不存在')
  }
  return store.list(owner, session, '', null)
}
