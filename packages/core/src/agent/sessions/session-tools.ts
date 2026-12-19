import { sql, type Kysely } from 'kysely'
import { dataContext } from '../../contracts/index.js'
import type { RunIdentity } from '../models.js'
import type {
  AgentSessionPhase, ConversationSessionsPort, SessionDirectoryEntry, SessionMessageEntry, SessionReadInput, SessionReadResult, SessionSendTarget,
} from '../tools/conversations/sessions.js'

interface SessionRow { id: number; title: string | null; source: string | null; summary: string | null; updated_at: string | null }
interface MessageRow { id: number; conversation_seq: number | string; role: string; content: string | null; content_json: unknown; created_at: string | null; sent_at: string | null }

function ownerKey(raw: string, backend: 'postgres' | 'sqlite'): string {
  const owner = dataContext(raw).ownerId
  return backend === 'sqlite' ? owner.replaceAll('-', '') : owner
}

function timestamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString()
  if (typeof value !== 'string') return ''
  return value.includes('T') ? value : `${value.replace(' ', 'T')}Z`
}

function parseBlocks(raw: unknown): unknown[] | null {
  if (raw == null) return null
  let parsed: unknown = raw
  if (typeof parsed === 'string') { try { parsed = JSON.parse(parsed) } catch { return [] } }
  if (parsed === null || parsed === undefined) return null
  return Array.isArray(parsed) ? parsed : [parsed]
}

/** 用户与助手共用可见性规则。普通文本块无需咕咕消息来源，未知结构不参与投影。 */
export function projectSessionMessageContent(row: Pick<MessageRow, 'content' | 'content_json' | 'role'>): { text: string; fromSessionId: number | null; sentAt: string | null; forwardable: boolean } {
  const plain = typeof row.content === 'string' ? row.content : ''
  const blocks = parseBlocks(row.content_json)
  if (blocks === null) return { text: plain, fromSessionId: null, sentAt: null, forwardable: true }
  let fromSessionId: number | null = null
  let sentAt: string | null = null
  let allowed = blocks.length > 0
  const texts: string[] = []
  for (const block of blocks) {
    if (!block || typeof block !== 'object' || Array.isArray(block)) { allowed = false; continue }
    const value = block as Record<string, unknown>
    if (value.type === 'agent-message') {
      if (typeof value.from_session_id === 'number') fromSessionId = value.from_session_id
      if (typeof value.sent_at === 'string') sentAt = value.sent_at
      if (typeof value.text === 'string') texts.push(value.text)
    } else if (value.type === 'text' || value.type === 'transcript' || value.type === 'attachment_text') {
      if (typeof value.text === 'string') texts.push(value.text)
    } else allowed = false
  }
  return { text: plain || texts.join('\n'), fromSessionId, sentAt, forwardable: allowed }
}

/** 桌面端查找、写入和唤醒共用此条件，群聊与子会话不接收投递。 */
export const desktopSessionDeliveryTarget = sql`(s.source IS NULL OR s.source='web')
  AND coalesce(s.chat_type,'c2c')='c2c'`

/** 会话工具使用的 owner 限定读取器；列表与消息均排除 subagent 与摘要。 */
export function createSqlAgentConversationSessionsReader(db: Kysely<any>, backend: 'postgres' | 'sqlite',
  executionPhases?: (ids: number[], ownerId: string) => Promise<Map<number, AgentSessionPhase>>,
): ConversationSessionsPort {
  const stamp = (column: string) => backend === 'postgres'
    ? sql`to_char(${sql.raw(column)} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') || 'Z'`
    : sql`${sql.raw(column)}`
  const pageSize = 200

  async function sessionOf(owner: string, sessionId: number, deliverable = false): Promise<SessionRow | null> {
    const target = backend === 'sqlite' ? desktopSessionDeliveryTarget : sql`(s.source IS NULL OR s.source='web')`
    const source = deliverable ? sql`AND ${target}` : sql``
    const result = await sql<SessionRow>`SELECT s.id, s.title, s.source, s.summary, ${stamp('s.updated_at')} AS updated_at
      FROM conversation_sessions s WHERE s.user_id=${owner} AND s.id=${sessionId} AND s.source IS DISTINCT FROM 'subagent' ${source}`.execute(db)
    const row = result.rows[0]
    return row ? { ...row, id: Number(row.id) } : null
  }

  function toEntry(row: MessageRow): SessionMessageEntry {
    const { text, fromSessionId, sentAt } = projectSessionMessageContent(row)
    const role = row.role === 'assistant' ? 'assistant' as const : 'user' as const
    return {
      message_id: Number(row.id), seq: Number(row.conversation_seq), role,
      content: text, created_at: timestamp(row.created_at),
      ...(row.sent_at ? { sent_at: timestamp(row.sent_at) } : {}),
      ...(fromSessionId !== null ? { received_from_session_id: fromSessionId, sent_at: sentAt ?? timestamp(row.sent_at) } : {}),
    }
  }

  async function fetchWindow(sessionId: number, options: { before?: number; after?: number; limit: number; role?: 'all' | 'user' | 'assistant' }): Promise<MessageRow[]> {
    const role = options.role && options.role !== 'all' ? sql`AND m.role=${options.role}` : sql``
    const direction = options.after !== undefined ? sql`ASC` : sql`DESC`
    const cursor = options.after !== undefined ? sql`AND m.conversation_seq > ${options.after}`
      : options.before !== undefined ? sql`AND m.conversation_seq < ${options.before}` : sql``
    const result = await sql<MessageRow>`SELECT m.id, m.conversation_seq, m.role, m.content, m.content_json, ${stamp('m.created_at')} AS created_at, ${stamp('m.sent_at')} AS sent_at
      FROM conversation_messages m WHERE m.session_id=${sessionId} AND m.role IN ('user','assistant') AND m.canonical_batch_id IS NULL ${role} ${cursor}
      ORDER BY m.conversation_seq ${direction} LIMIT ${options.limit}`.execute(db)
    return options.after !== undefined ? [...result.rows] : [...result.rows.reverse()]
  }

  function usable(row: MessageRow, role: 'all' | 'user' | 'assistant'): boolean {
    if (role !== 'all' && row.role !== role) return false
    const projected = projectSessionMessageContent(row)
    if (!projected.forwardable) return false
    return projected.text.trim().length > 0
  }

  async function collectDescending(sessionId: number, role: 'all' | 'user' | 'assistant', limit: number, options: { before?: number; accept?: (row: MessageRow) => boolean; signal: AbortSignal }): Promise<MessageRow[]> {
    const out: MessageRow[] = []
    let before = options.before
    while (out.length < limit) {
      options.signal.throwIfAborted()
      const chunk = await fetchWindow(sessionId, { before, limit: pageSize, role })
      if (!chunk.length) break
      for (let index = chunk.length - 1; index >= 0 && out.length < limit; index--) {
        const row = chunk[index]!
        if (usable(row, role) && (!options.accept || options.accept(row))) out.push(row)
      }
      const oldest = Number(chunk[0]!.conversation_seq)
      if (before !== undefined && oldest >= before) break
      before = oldest
      if (chunk.length < pageSize) break
    }
    return out.reverse()
  }

  async function collectAscending(sessionId: number, role: 'all' | 'user' | 'assistant', limit: number, after: number, signal: AbortSignal): Promise<{ rows: MessageRow[]; hasMore: boolean }> {
    const out: MessageRow[] = []
    let cursor = after
    while (out.length <= limit) {
      signal.throwIfAborted()
      const chunk = await fetchWindow(sessionId, { after: cursor, limit: pageSize, role })
      if (!chunk.length) return { rows: out.slice(0, limit), hasMore: false }
      for (const row of chunk) {
        if (!usable(row, role)) continue
        if (out.length === limit) return { rows: out, hasMore: true }
        out.push(row)
      }
      cursor = Number(chunk[chunk.length - 1]!.conversation_seq)
      if (chunk.length < pageSize) return { rows: out, hasMore: false }
    }
    return { rows: out.slice(0, limit), hasMore: true }
  }

  const sessionEntry = (row: SessionRow, phase: AgentSessionPhase = 'idle'): SessionDirectoryEntry => ({
    session_id: Number(row.id), title: row.title || '未命名对话', source: row.source, summary: row.summary || '', updated_at: timestamp(row.updated_at),
    execution_phase: phase,
  })

  return {
    async list(identity, input, signal) {
      signal.throwIfAborted()
      const owner = ownerKey(identity.ownerId, backend)
      const source = input.source === 'web' ? sql`AND (s.source IS NULL OR s.source='web')`
        : input.source ? sql`AND s.source=${input.source}` : sql``
      const status = input.status
      const scanSize = status && status !== 'all' ? pageSize : input.limit
      const entries: SessionDirectoryEntry[] = []
      for (let offset = 0; entries.length < input.limit; offset += scanSize) {
        signal.throwIfAborted()
        const { rows } = await sql<SessionRow>`SELECT s.id, s.title, s.source, s.summary, ${stamp('s.updated_at')} AS updated_at
          FROM conversation_sessions s WHERE s.user_id=${owner} AND s.source IS DISTINCT FROM 'subagent' ${source}
          ORDER BY s.updated_at DESC, s.id DESC LIMIT ${scanSize} OFFSET ${offset}`.execute(db)
        const phases = rows.length ? await executionPhases?.(rows.map(row => Number(row.id)), identity.ownerId) : undefined
        signal.throwIfAborted()
        for (const row of rows) {
          const entry = sessionEntry(row, phases?.get(Number(row.id)))
          if (!status || status === 'all' || entry.execution_phase === status) entries.push(entry)
          if (entries.length === input.limit) break
        }
        if (rows.length < scanSize) break
      }
      return entries
    },
    async read(identity: RunIdentity, input: SessionReadInput, signal: AbortSignal): Promise<SessionReadResult | null> {
      signal.throwIfAborted()
      const owner = ownerKey(identity.ownerId, backend)
      const session = await sessionOf(owner, input.session_id)
      if (!session) return null
      const phase = (await executionPhases?.([session.id], identity.ownerId))?.get(session.id)
      const limit = input.limit
      const role = input.role ?? 'all'
      let rows: MessageRow[] = []
      let hasMore = false
      if (input.around_message_id !== undefined) {
        const anchor = (await sql<{ seq: number | string }>`SELECT m.conversation_seq AS seq FROM conversation_messages m
          WHERE m.session_id=${input.session_id} AND m.id=${input.around_message_id} AND m.role IN ('user','assistant')
            AND m.canonical_batch_id IS NULL`.execute(db)).rows[0]
        if (!anchor) return { ...sessionEntry(session, phase), messages: [], has_more: false }
        const seq = Number(anchor.seq)
        const candidate = (await fetchWindow(input.session_id, { after: seq - 1, limit: 1 }))[0]
        const middle = candidate && Number(candidate.conversation_seq) === seq && usable(candidate, role) ? [candidate] : []
        const remaining = limit - middle.length
        const older = await collectDescending(input.session_id, role, remaining + 1, { before: seq, signal })
        const newer = await collectAscending(input.session_id, role, remaining + 1, seq, signal)
        const initialOlder = Math.min(older.length, Math.floor(remaining / 2))
        const takeNewer = Math.min(newer.rows.length, remaining - initialOlder)
        const takeOlder = Math.min(older.length, remaining - takeNewer)
        rows = [...older.slice(older.length - takeOlder), ...middle, ...newer.rows.slice(0, takeNewer)]
        hasMore = older.length > takeOlder || newer.rows.length > takeNewer || newer.hasMore
      } else if (input.after_seq !== undefined) {
        const page = await collectAscending(input.session_id, role, limit, input.after_seq, signal)
        rows = page.rows
        hasMore = page.hasMore
      } else {
        const needle = input.query?.toLowerCase()
        rows = await collectDescending(input.session_id, role, limit + 1, {
          before: input.before_seq, signal,
          accept: needle === undefined ? undefined : row => projectSessionMessageContent(row).text.toLowerCase().includes(needle),
        })
        hasMore = rows.length > limit
        if (hasMore) rows.shift()
      }
      signal.throwIfAborted()
      return { ...sessionEntry(session, phase), messages: rows.map(toEntry), has_more: hasMore }
    },
    async rejectionReason(identity, sessionId) {
      const session = await sessionOf(ownerKey(identity.ownerId, backend), sessionId)
      if (!session) return null
      if (!await sessionOf(ownerKey(identity.ownerId, backend), sessionId, true)) return '目标会话不接受投递，暂不支持群聊'
      return null
    },
    async target(identity: RunIdentity, sessionId: number, signal: AbortSignal): Promise<SessionSendTarget | null> {
      signal.throwIfAborted()
      const owner = ownerKey(identity.ownerId, backend)
      const session = await sessionOf(owner, sessionId, true)
      signal.throwIfAborted()
      return session ? { session_id: Number(session.id), title: session.title || '未命名对话', source: session.source } : null
    },
  }
}
