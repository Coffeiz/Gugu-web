import { droppedFileReferenceId, workspaceFileReferenceId } from './desktop-references.js'
import { selectionSnapshotSchema } from './selection-reference.js'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Kysely, PostgresDialect, sql, type Transaction } from 'kysely'
import type { Pool } from 'pg'
import { CoreError, dataContext } from '../../contracts/index.js'
import { databaseTime, nowUtc } from '../../data/codec.js'
import { z } from 'zod'

export class QueueSessionNotFound extends Error { constructor() { super('对话不存在') } }
export class QueueConflict extends Error { constructor() { super('队列标识与会话不一致') } }
type Item = Record<string, unknown>
type Row = { sessionId: number | null; items: unknown }
type Db = Kysely<any>
export const pendingQueueAttachmentSchema = z.object({
  file_path: z.string().max(4096).regex(/^\/(personal|project|workspace)\/[^\\\p{Cc}]+$/u).optional(), attach_id: z.string().max(128).optional(),
  name: z.string().max(512).optional(), ext: z.string().max(32).optional(),
  size: z.number().int().nonnegative().optional(), size_bytes: z.number().int().nonnegative().optional(),
  kind: z.string().max(32).optional(), mime: z.string().max(128).nullish(),
  qq_face: z.boolean().optional(), quoted: z.boolean().optional(), upload: z.boolean().optional(),
  duration: z.number().nonnegative().nullish(),
  img_width: z.number().int().nonnegative().nullish(), img_height: z.number().int().nonnegative().nullish(),
  transcript: z.string().max(8000).optional(),
})
const fileReferenceSchema = z.object({
  type: z.enum(['file', 'folder']), id: z.string().regex(workspaceFileReferenceId), label: z.string().max(512), selection: selectionSnapshotSchema.optional(),
}).strict()
export const pendingQueueReferenceSchema = z.union([z.object({ type: z.enum(['project', 'client', 'event', 'conversation', 'canvas_note', 'skill', 'mcp', 'scheduled_task']), id: z.union([z.number().int().positive(), z.string().uuid()]), label: z.string().max(512), selection: selectionSnapshotSchema.optional() }).strict(), z.object({
  type: z.literal('skill'), id: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u), label: z.string().max(512),
}).strict(), fileReferenceSchema])
export const pendingQueueItemSchema = z.object({ key: z.number().int().positive(), text: z.string().max(200_000), attachments: z.array(pendingQueueAttachmentSchema).max(32).default([]), references: z.array(pendingQueueReferenceSchema).max(50).default([]) }).strict()
const queueKey = z.number().int().positive()
export const pendingQueueChangeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('take'), key: queueKey, expectedText: z.string().max(200_000) }).strict(),
  z.object({ kind: z.literal('edit'), key: queueKey, expectedText: z.string().max(200_000), text: z.string().max(200_000) }).strict(),
  z.object({ kind: z.literal('move'), key: queueKey, target: queueKey, expectedOrder: z.array(queueKey).max(200) }).strict(),
])
export type PendingQueueChange = z.infer<typeof pendingQueueChangeSchema>

const desktopPendingQueueItemSchema = pendingQueueItemSchema.extend({
  references: z.array(z.union([
    pendingQueueReferenceSchema, fileReferenceSchema.extend({ id: z.string().regex(droppedFileReferenceId) }),
  ])).max(50).default([]),
  modelId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u).optional(),
})


export function mergePendingQueueItems(existing: unknown, incoming: Item[], removed: number[]): Item[] {
  const byKey = new Map<unknown, Item>()
  for (const item of Array.isArray(existing) ? existing : []) if (item && typeof item === 'object' && !Array.isArray(item)) byKey.set(item.key, item)
  for (const key of removed) byKey.delete(key)
  for (const item of incoming) byKey.set(item.key, { ...byKey.get(item.key), ...item })
  return [...byKey.values()]
}
export function visiblePendingQueueItems(queueId: string, sessionId: number | null, items: unknown, now: number, trustedProjection = false): Array<Item & { queue_id: string; session_id: number | null; claimed: boolean; steering?: boolean }> {
  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return []
    const { _claim_token: token, _claim_until: until, _steer_run_id: _steerRunId, claimed, ...visible } = item as Item
    return [{ ...visible, ...(typeof _steerRunId === 'string' ? { steering: true } : {}), queue_id: queueId, session_id: sessionId, claimed: trustedProjection ? claimed === true : Boolean(token && typeof until === 'number' && until > now) }]
  })
}
function matches(stored: unknown, token: string) {
  if (typeof stored !== 'string') return false
  const left = Buffer.from(stored), right = Buffer.from(token)
  return left.length === right.length && timingSafeEqual(left, right)
}

/** 调用方必须使用受控 SQLite 单写入连接；事务在任何读取之前获取写锁。 */
export function createSqlAgentPendingQueue(db: Db, dialect: 'postgres' | 'sqlite', options: {
  isSessionActive?(sessionId: number, tx: Transaction<any>): Promise<boolean>; nowSeconds?: () => number; createToken?: () => string; clock?: () => string
}) {
  const now = options.nowSeconds ?? (() => Date.now() / 1000), token = options.createToken ?? (() => randomBytes(32).toString('base64url'))
  const ownerKey = (owner: string) => { const id = dataContext(owner).ownerId; return dialect === 'sqlite' ? id.replaceAll('-', '') : id }
  const validQueue = (id: string) => { if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new TypeError('队列标识无效') }
  const validSession = (id: number) => { if (!Number.isSafeInteger(id) || id < 1) throw new TypeError('会话身份无效') }
  const itemSchema = dialect === 'sqlite' ? desktopPendingQueueItemSchema : pendingQueueItemSchema
  const validItems = (items: Item[]): Item[] => { const result = z.array(itemSchema).max(200).safeParse(items); if (!result.success) throw new TypeError('队列项目无效'); return result.data }
  const decode = (value: unknown): unknown => {
    if (dialect !== 'sqlite' || typeof value !== 'string') return value
    try { return JSON.parse(value) }
    catch (error) {
      if (error instanceof SyntaxError) throw new CoreError('storage_error', '队列数据格式无效')
      throw error
    }
  }
  const row = (value: { session_id: number | null; items: unknown } | undefined): Row | null => value ? { sessionId: value.session_id, items: decode(value.items) } : null
  async function transaction<T>(owner: string, queueId: string, work: (tx: Transaction<any>) => Promise<T>, session?: number): Promise<T> {
    validQueue(queueId)
    if (session !== undefined) validSession(session)
    return db.transaction().execute(async tx => {
      if (dialect === 'postgres' && session !== undefined) await sql`SELECT id FROM conversation_sessions WHERE id=${session} AND user_id=${owner} FOR UPDATE`.execute(tx)
      if (dialect === 'postgres') await sql`SELECT pg_advisory_xact_lock(hashtextextended(${JSON.stringify([owner, queueId])}, 0))`.execute(tx)
      else await sql`UPDATE conversation_pending_queues SET items=items WHERE user_id=${owner} AND queue_id=${queueId}`.execute(tx)
      return work(tx)
    })
  }
  async function owned(tx: Transaction<any>, owner: string, session: number, queueId: string) {
    const suffix = dialect === 'postgres' ? sql` FOR UPDATE` : sql``
    const found = await sql`SELECT id FROM conversation_sessions WHERE id=${session} AND user_id=${owner}${suffix}`.execute(tx)
    if (!found.rows.length) throw new QueueSessionNotFound()
    if (queueId !== `session-${session}`) throw new QueueConflict()
  }
  async function read(tx: Db | Transaction<any>, owner: string, queueId: string, lock = false): Promise<Row | null> {
    const suffix = lock && dialect === 'postgres' ? sql` FOR UPDATE` : sql``
    const result = await sql<{ session_id: number | null; items: unknown }>`SELECT session_id,items FROM conversation_pending_queues WHERE user_id=${owner} AND queue_id=${queueId}${suffix}`.execute(tx)
    return row(result.rows[0])
  }
  async function write(tx: Db, owner: string, queueId: string, session: number | null, items: Item[]) {
    if (!items.length) { await sql`DELETE FROM conversation_pending_queues WHERE user_id=${owner} AND queue_id=${queueId}`.execute(tx); return }
    const data = JSON.stringify(items), value = dialect === 'postgres' ? sql`${data}::jsonb` : sql`${data}`
    const timestamp = dialect === 'postgres' ? sql`CURRENT_TIMESTAMP` : sql`${databaseTime((options.clock ?? nowUtc)(), 'sqlite')}`
    await sql`INSERT INTO conversation_pending_queues(user_id,queue_id,session_id,items,updated_at) VALUES (${owner},${queueId},${session},${value},${timestamp})
      ON CONFLICT(user_id,queue_id) DO UPDATE SET session_id=excluded.session_id,items=excluded.items,updated_at=excluded.updated_at`.execute(tx)
  }
  return {
    async steer(ownerId: string, session: number, queueId: string, key: number, expectedRunId: string) {
      if (!Number.isSafeInteger(key) || key < 1 || typeof expectedRunId !== 'string' || !expectedRunId || expectedRunId.length > 128)
        throw new TypeError('引导参数无效')
      const owner = ownerKey(ownerId)
      return transaction(owner, queueId, async tx => {
        await owned(tx, owner, session, queueId)
        const current = await read(tx, owner, queueId, true)
        const items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
        const item = items.find(value => value?.key === key)
        if (!item || item._claim_token && Number(item._claim_until) > now()) return false
        const { text, attachments, references } = itemSchema.parse({
          key, text: item.text, attachments: item.attachments, references: item.references,
        })
        if ((!text.trim() && !references.length && !attachments.length)
          || attachments.some(attachment => !attachment.attach_id)) return false
        const suffix = dialect === 'postgres' ? sql` FOR UPDATE` : sql``
        const run = await sql`SELECT run_id FROM agent_run_checkpoints
          WHERE user_id=${owner} AND session_id=${session} AND run_id=${expectedRunId}
          AND status='running' AND phase<>'decision'${suffix}`.execute(tx)
        if (!run.rows.length) return false
        if (item._steer_run_id === expectedRunId) return true
        await write(tx, owner, queueId, session, items.map(value => value === item ? { ...item, _steer_run_id: expectedRunId } : value))
        return true
      }, session)
    },
    async readSteered(ownerId: string, session: number, runId: string) {
      const current = await read(db, ownerKey(ownerId), `session-${session}`)
      const items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
      return items.filter(item => item?._steer_run_id === runId).map(item => {
        const { key, text, attachments, references } = item
        return itemSchema.parse({ key, text, attachments, references })
      })
    },
    // 调用方持有运行提交事务，并已锁定会话及 checkpoint。
    async consumeSteered(tx: Db, ownerId: string, session: number, runId: string, keys: readonly number[],
      claimAttachments?: (messageId: number, ids: readonly string[]) => Promise<readonly Record<string, unknown>[]>) {
      const owner = ownerKey(ownerId), queueId = `session-${session}`
      const current = await read(tx, owner, queueId, true)
      const items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
      const selected = new Set(keys)
      const remaining = items.filter(item => item?._steer_run_id !== runId || !selected.has(item.key as number))
      if (items.length - remaining.length !== selected.size) throw new CoreError('conflict', '引导消息已变更')
      const at = dialect === 'postgres' ? sql`CURRENT_TIMESTAMP` : sql`${databaseTime((options.clock ?? nowUtc)(), 'sqlite')}`
      for (const key of selected) {
        const item = items.find(value => value.key === key && value._steer_run_id === runId)!
        const allocation = await sql<{ last_message_seq: number | string }>`UPDATE conversation_sessions
          SET last_message_seq=last_message_seq+1,updated_at=${at}
          WHERE id=${session} AND user_id=${owner} RETURNING last_message_seq`.execute(tx)
        if (!allocation.rows.length) throw new QueueSessionNotFound()
        const references = JSON.stringify(item.references ?? [])
        const referenceValue = dialect === 'postgres' ? sql`${references}::jsonb` : sql`${references}`
        const inserted = await sql<{ id: number | string }>`INSERT INTO conversation_messages
          (session_id,conversation_seq,role,content,client_message_id,run_id,references_json,created_at,sent_at)
          VALUES(${session},${allocation.rows[0]!.last_message_seq},'user',${String(item.text)},${`steer:${runId}:${key}`},${runId},${referenceValue},${at},${at})
          RETURNING id`.execute(tx)
        const attachments = z.array(pendingQueueAttachmentSchema).parse(item.attachments ?? [])
        if (attachments.length) {
          const ids = attachments.map(attachment => attachment.attach_id)
          if (!claimAttachments || ids.some(id => !id)) throw new CoreError('invalid_request', '引导附件不可用')
          const messageId = Number(inserted.rows[0]?.id)
          if (!Number.isSafeInteger(messageId) || messageId < 1) throw new CoreError('storage_error', '引导消息写入失败')
          const cards = await claimAttachments(messageId, ids as string[])
          const encoded = JSON.stringify(cards)
          const files = dialect === 'postgres' ? sql`${encoded}::jsonb` : sql`${encoded}`
          await sql`UPDATE conversation_messages SET files=${files} WHERE session_id=${session} AND id=${messageId}`.execute(tx)
        }
      }
      await write(tx, owner, queueId, session, remaining)
    },
    async consumeClaim(tx: Transaction<any>, ownerId: string, session: number, key: number, claimToken: string) {
      const owner = ownerKey(ownerId), queueId = `session-${session}`
      await owned(tx, owner, session, queueId)
      const current = await read(tx, owner, queueId, true)
      const items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
      const head = items[0]
      if (head?.key !== key || !matches(head._claim_token, claimToken) || !(Number(head._claim_until) > now()))
        throw new CoreError('conflict', '待发送队列认领冲突')
      await write(tx, owner, queueId, session, items.slice(1))
    },
    readQueue: async (owner: string, queueId: string) => {
      validQueue(queueId)
      const current = await read(db, ownerKey(owner), queueId)
      return current ? { sessionId: current.sessionId, items: visiblePendingQueueItems(queueId, current.sessionId, current.items, now()), projected: true as const } : null
    },
    async readImportedDrafts(owner: string) {
      owner = ownerKey(owner)
      const result = await sql<{ queue_id: string; items: unknown }>`SELECT queue_id,items FROM conversation_pending_queues WHERE user_id=${owner} AND session_id IS NULL AND queue_id LIKE 'import-%' ORDER BY updated_at,queue_id`.execute(db)
      const time = now()
      return result.rows.map(item => ({ queueId: item.queue_id, items: visiblePendingQueueItems(item.queue_id, null, decode(item.items), time), projected: true as const }))
    },
    replaceDraft: (owner: string, queueId: string, items: Item[]) => { owner = ownerKey(owner); items = validItems(items); if (queueId.startsWith('session-')) throw new QueueConflict(); return transaction(owner, queueId, async tx => {
      if ((await read(tx, owner, queueId, true))?.sessionId != null) throw new QueueConflict()
      await write(tx, owner, queueId, null, items)
    }) },
    patch: (owner: string, queueId: string, session: number | null, items: Item[], removed: number[], change?: PendingQueueChange) => { owner = ownerKey(owner); items = validItems(items); if (!Array.isArray(removed) || removed.length > 200 || removed.some(key => !Number.isSafeInteger(key))) throw new TypeError('队列项目无效'); return transaction(owner, queueId, async tx => {
      if (session !== null) await owned(tx, owner, session, queueId)
      else if (!change || queueId.startsWith('session-')) throw new QueueConflict()
      const current = await read(tx, owner, queueId, true)
      if (session === null && current?.sessionId !== null) throw new QueueConflict()
      if (!current && !items.length && !change) return
      const existing = Array.isArray(current?.items) ? current.items as Item[] : []
      const protectedKeys = new Set(existing.filter(item => item?._claim_token && Number(item._claim_until) > now()).map(item => item.key))
      if (change !== undefined) {
        const command = pendingQueueChangeSchema.safeParse(change)
        if (!command.success || items.length || removed.length) throw new CoreError('invalid_request', '队列修改参数无效')
        const input = command.data
        const index = existing.findIndex(item => item?.key === input.key)
        const item = existing[index]
        if (!item || protectedKeys.has(item.key) || item._steer_run_id) throw new QueueConflict()
        if (input.kind === 'take') {
          if (item.text !== input.expectedText) throw new QueueConflict()
          existing.splice(index, 1)
        } else if (input.kind === 'edit') {
          const text = input.text.trim()
          if (item.text !== input.expectedText) throw new QueueConflict()
          if (!text && !(item.attachments as unknown[] | undefined)?.length && !(item.references as unknown[] | undefined)?.length)
            throw new CoreError('invalid_request', '排队消息不能为空')
          existing[index] = { ...item, text }
        } else {
          const target = existing.findIndex(value => value?.key === input.target)
          if (target < 0 || existing.length !== input.expectedOrder.length
            || existing.some((value, i) => value?.key !== input.expectedOrder[i])
            || existing.slice(Math.min(index, target), Math.max(index, target) + 1)
              .some(value => protectedKeys.has(value.key) || value._steer_run_id)) throw new QueueConflict()
          existing.splice(index, 1)
          existing.splice(target, 0, item)
        }
        await write(tx, owner, queueId, session, existing)
        return
      }
      const reserved = existing.filter(item => typeof item?._steer_run_id === 'string')
      if (reserved.length) {
        const running = await sql<{ run_id: string }>`SELECT run_id FROM agent_run_checkpoints
          WHERE user_id=${owner} AND session_id=${session} AND status IN ('running','waiting','preparing')`.execute(tx)
        const active = new Set<unknown>(running.rows.map(row => row.run_id))
        for (const item of reserved) {
          if (active.has(item._steer_run_id)) protectedKeys.add(item.key)
          else delete item._steer_run_id
        }
      }
      await write(tx, owner, queueId, session, mergePendingQueueItems(existing,
        items.filter(item => !protectedKeys.has(item.key)), removed.filter(key => !protectedKeys.has(key))))
    }, session ?? undefined) },
    claim: async (owner: string, session: number, queueId: string, key: number) => { owner = ownerKey(owner); if (!Number.isSafeInteger(key) || key < 1) throw new TypeError('队列项目无效'); return transaction(owner, queueId, async tx => {
      await owned(tx, owner, session, queueId)
      if (!options.isSessionActive) throw new Error('会话运行状态服务不可用')
      if (await options.isSessionActive(session, tx)) return { claimToken: null, reason: 'session_active' as const }
      const current = await read(tx, owner, queueId, true), items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
      const item = items[0]
      if (item?.key !== key) return { claimToken: null, reason: 'queue_changed' as const }
      const time = now()
      if (!item || item._claim_token && typeof item._claim_until === 'number' && item._claim_until > time) return { claimToken: null }
      const claimToken = token()
      const { _steer_run_id: _steerRunId, ...ordinary } = item
      await write(tx, owner, queueId, session, items.map(value => value === item ? { ...ordinary, _claim_token: claimToken, _claim_until: time + 60 } : value))
      return { claimToken, text: String(item.text ?? '') }
    }, session) },
    release: (owner: string, session: number, queueId: string, key: number, claimToken: string) => { owner = ownerKey(owner); if (!Number.isSafeInteger(key) || key < 1 || typeof claimToken !== 'string' || !claimToken || claimToken.length > 128) throw new TypeError('认领参数无效'); return transaction(owner, queueId, async tx => {
      await owned(tx, owner, session, queueId)
      const current = await read(tx, owner, queueId, true), items = current?.sessionId === session && Array.isArray(current.items) ? current.items as Item[] : []
      const index = items.findIndex(value => value && typeof value === 'object' && value.key === key && matches(value._claim_token, claimToken))
      if (index < 0) return false
      const updated = [...items], { _claim_token: _token, _claim_until: _until, ...visible } = updated[index]!
      updated[index] = visible
      await write(tx, owner, queueId, session, updated)
      return true
    }, session) },
  }
}

/** 不拥有连接池生命周期，由 Host 关闭共享池。 */
export function createPostgresAgentPendingQueue(pool: Pick<Pool, 'query' | 'connect'>, options: Parameters<typeof createSqlAgentPendingQueue>[2]) {
  return createSqlAgentPendingQueue(new Kysely<any>({ dialect: new PostgresDialect({ pool: pool as Pool }) }), 'postgres', options)
}
