import { createHash } from 'node:crypto'
import { calendarEventResponse, calendarEventSnapshot } from '../event-projection.js'

export interface CalendarEventCreateInput {
  title: string
  date: string
  time: string | null
  end_time: string | null
  type: string
  contact_id?: number | null
  client: string | null
  project_id: number | null
  description: string | null
}

export interface CalendarEventRecord extends CalendarEventCreateInput {
  id: number
  version?: number | null
  deleted_at?: string | null
}

export interface CalendarEventResponse {
  id: number
  title: string
  date: string
  time: string | null
  endTime: string | null
  type: string
  contact_id?: number | null
  client: string | null
  projectId: number | null
  description: string | null
  version: number
}

export interface CalendarEventUndoRecord {
  contextId: string
  resource: 'calendar'
  action: 'create'
  targetRefs: Array<{ kind: 'event'; id: number }>
  beforeState: { items: Record<string, never> }
  afterState: { items: Record<string, Record<string, unknown>> }
  baseVersions: Record<string, { version: 0 }>
}

export interface EventCreateTransaction {
  /** Must scope by owner and key hash. */
  findIdempotent(keyHash: string): Promise<{ fingerprint: string; event: CalendarEventRecord } | null>
  /** Must check ownership and soft deletion in the same transaction. */
  projectExistsForOwner(projectId: number): Promise<boolean>
  /** Must insert inside a DB savepoint and translate only the calendar idempotency unique violation. */
  insertWithSavepoint(
    input: CalendarEventCreateInput,
    idempotency: { keyHash: string; fingerprint: string } | null,
  ): Promise<CalendarEventRecord>
  /** Agent活动提醒与事件在同一事务创建；未使用提醒能力的API调用保持兼容。 */
  createEventReminder?(event: CalendarEventRecord, reminder: PreparedEventReminder): Promise<EventCreateReminderRecord>
  listEventReminders?(eventId: number): Promise<EventCreateReminderRecord[]>
  /** Must enqueue the durable RAG job in the same transaction as the event. */
  enqueueRagIndex(eventId: number): Promise<void>
  /** Must persist the Undo row using the same transaction as the event insert. */
  recordUndo(record: CalendarEventUndoRecord): Promise<void>
}

export interface EventCreatePublication {
  ownerId: string
  origin: string | null
  operation: 'create'
  entityId: number
  eventPayload: CalendarEventResponse
}

export interface EventCreateStore {
  /** The callback must commit on success and roll back on rejection. */
  transaction<T>(ownerId: string, work: (tx: EventCreateTransaction) => Promise<T>): Promise<T>
  /** Publish to the calendar event bus only after transaction() has committed. */
  publishCalendarEvent(publication: EventCreatePublication): Promise<void>
}

export interface CreateCalendarEventOptions {
  ownerId: string
  input: unknown
  idempotencyKey?: string | null
  undoContextId?: string | null
  clientId?: string | null
  /** Agent原始参数用于幂等指纹，保留all_day、别名及空提醒数组等调用语义。 */
  idempotencyPayload?: unknown
  reminders?: readonly PreparedEventReminder[]
  now?: number
}

export interface CreateCalendarEventResult {
  event: CalendarEventResponse
  created: boolean
  reminders?: EventCreateReminderRecord[]
}

export interface PreparedEventReminder {
  executionMode?: 'reminder' | 'instruction'
  leadMinutes: number
  channels: string
  deliveryTargets: unknown
  enabled: boolean
  cron: string
  startAt: Date
  scheduleKind: 'once'
  name: string
  payload: string
}

export interface EventCreateReminderRecord extends PreparedEventReminder { id: number }

export class EventCreateError extends Error {
  constructor(readonly statusCode: 400 | 409 | 422, message: string) {
    super(message)
    this.name = 'EventCreateError'
  }
}

/** Raised by a host adapter only after the failed insert savepoint has been rolled back. */
export class CalendarEventIdempotencyUniqueViolation extends Error {
  constructor() {
    super('calendar event idempotency key already exists')
    this.name = 'CalendarEventIdempotencyUniqueViolation'
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readAlias(body: Record<string, unknown>, snake: string, camel: string): unknown {
  return body[snake] === undefined ? body[camel] : body[snake]
}

function optionalString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new EventCreateError(422, `${field} 必须是字符串`)
  return value
}

/** 把下划线字段和 API 驼峰别名归一为统一参数。 */
export function parseEventCreateInput(value: unknown): CalendarEventCreateInput {
  if (!isObject(value)) throw new EventCreateError(422, '请求内容必须是对象')
  const title = value.title
  const date = value.date
  if (typeof title !== 'string') throw new EventCreateError(422, 'title 必须是字符串')
  if (typeof date !== 'string') throw new EventCreateError(422, 'date 必须是字符串')

  const projectValue = readAlias(value, 'project_id', 'projectId')
  let projectId: number | null = null
  if (projectValue !== undefined && projectValue !== null) {
    const parsedProjectId = typeof projectValue === 'string' && /^[-+]?\d+$/.test(projectValue.trim())
      ? Number(projectValue)
      : typeof projectValue === 'number' ? projectValue : Number.NaN
    if (!Number.isSafeInteger(parsedProjectId))
      throw new EventCreateError(422, 'project_id 必须是整数')
    projectId = parsedProjectId
  }
  const eventType = value.type === undefined ? 'event' : value.type
  if (typeof eventType !== 'string') throw new EventCreateError(422, 'type 必须是字符串')

  return {
    title,
    date,
    time: optionalString(value.time, 'time'),
    end_time: optionalString(readAlias(value, 'end_time', 'endTime'), 'end_time'),
    type: eventType,
    ...(value.contact_id !== undefined ? { contact_id: value.contact_id as number | null } : {}),
    client: optionalString(value.client, 'client'),
    project_id: projectId,
    description: optionalString(value.description, 'description'),
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

export function calendarEventFingerprint(input: CalendarEventCreateInput): string {
  return digest(canonical(input))
}

function idempotencyValues(key: string | null | undefined, input: CalendarEventCreateInput, payload?: unknown) {
  if (key == null) return null
  const normalized = String(key).trim()
  if (!normalized || [...normalized].length > 256)
    throw new EventCreateError(422, 'Idempotency-Key 必须为 1 至 256 个字符')
  return { keyHash: digest(normalized), fingerprint: payload === undefined ? calendarEventFingerprint(input) : digest(canonical(payload)) }
}

function eventResponse(event: CalendarEventRecord): CalendarEventResponse {
  return calendarEventResponse(event)
}

function makeUndoRecord(contextId: string, event: CalendarEventRecord): CalendarEventUndoRecord {
  const ref = `event:${event.id}`
  return {
    contextId: contextId.slice(0, 128),
    resource: 'calendar',
    action: 'create',
    targetRefs: [{ kind: 'event', id: event.id }],
    beforeState: { items: {} },
    afterState: { items: { [ref]: calendarEventSnapshot(event) } },
    baseVersions: { [ref]: { version: 0 } },
  }
}

function conflict(): EventCreateError {
  return new EventCreateError(409, '该 Idempotency-Key 已用于不同的创建内容')
}

export async function createCalendarEvent(
  store: EventCreateStore,
  options: CreateCalendarEventOptions,
): Promise<CreateCalendarEventResult> {
  if (!options.ownerId || typeof options.ownerId !== 'string')
    throw new EventCreateError(422, '用户身份无效')
  const input = parseEventCreateInput(options.input)
  const idem = idempotencyValues(options.idempotencyKey, input, options.idempotencyPayload)
  const reminders = options.reminders ?? []
  const now = options.now ?? Date.now()

  const result = await store.transaction(options.ownerId, async (tx) => {
    if (idem) {
      const existing = await tx.findIdempotent(idem.keyHash)
      if (existing) {
        if (existing.fingerprint !== idem.fingerprint) throw conflict()
        const rows = reminders.length ? await requiredEventReminders(tx, existing.event.id) : []
        return { event: eventResponse(existing.event), created: false, reminders: rows }
      }
    }
    if (input.project_id !== null && !await tx.projectExistsForOwner(input.project_id))
      throw new EventCreateError(400, '关联的项目不存在')

    let event: CalendarEventRecord
    try {
      event = await tx.insertWithSavepoint(input, idem)
    } catch (error) {
      if (!(error instanceof CalendarEventIdempotencyUniqueViolation) || !idem) throw error
      // Adapter guarantees the insert savepoint is rolled back before this read.
      const winner = await tx.findIdempotent(idem.keyHash)
      if (!winner) throw error
      if (winner.fingerprint !== idem.fingerprint) throw conflict()
      const rows = reminders.length ? await requiredEventReminders(tx, winner.event.id) : []
      return { event: eventResponse(winner.event), created: false, reminders: rows }
    }

    const rows: EventCreateReminderRecord[] = []
    const seenCrons = new Set<string>()
    for (const reminder of reminders) {
      validatePreparedReminder(event, reminder, now)
      if (seenCrons.has(reminder.cron)) throw new EventCreateError(422, 'reminders 中存在相同的触发时刻，请删除重复项')
      seenCrons.add(reminder.cron)
      if (!tx.createEventReminder) throw new EventCreateError(422, '活动提醒写入能力不可用')
      rows.push(await tx.createEventReminder(event, reminder))
    }

    await tx.enqueueRagIndex(event.id)
    const contextId = options.undoContextId?.trim()
    if (contextId) await tx.recordUndo(makeUndoRecord(contextId, event))
    return { event: eventResponse(event), created: true, reminders: rows }
  })

  if (result.created) {
    try {
      await store.publishCalendarEvent({
        ownerId: options.ownerId,
        origin: options.clientId?.trim() || null,
        operation: 'create',
        entityId: result.event.id,
        eventPayload: result.event,
      })
    } catch {
      // The event and Undo are already committed; notification is best-effort.
    }
  }
  return result
}

async function requiredEventReminders(tx: EventCreateTransaction, eventId: number): Promise<EventCreateReminderRecord[]> {
  if (!tx.listEventReminders) throw new EventCreateError(422, '活动提醒读取能力不可用')
  return tx.listEventReminders(eventId)
}

function validatePreparedReminder(event: CalendarEventRecord, reminder: PreparedEventReminder, now: number): void {
  if (!Number.isSafeInteger(reminder.leadMinutes)) throw new EventCreateError(422, 'lead_minutes 需为整数分钟（0=活动开始时）')
  if (reminder.leadMinutes < 0) throw new EventCreateError(422, 'lead_minutes 不能为负')
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(event.date)
  if (!match) throw new EventCreateError(422, '事件日期无效')
  const [year, month, day] = match.slice(1).map(Number) as [number, number, number]
  const [hour, minute] = (event.time || '09:00').split(':').map(Number) as [number, number]
  const base = new Date(0)
  base.setUTCFullYear(year, month - 1, day); base.setUTCHours(hour, minute, 0, 0)
  if (base.getUTCFullYear() !== year || base.getUTCMonth() !== month - 1 || base.getUTCDate() !== day
    || !Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59)
    throw new EventCreateError(422, '事件日期或时间无效')
  const fireWall = base.getTime() - reminder.leadMinutes * 60_000
  const fireUtc = fireWall - 8 * 60 * 60 * 1000
  if (reminder.enabled && fireUtc <= now) {
    const fire = new Date(fireWall)
    const formatted = `${fire.getUTCFullYear()}-${String(fire.getUTCMonth() + 1).padStart(2, '0')}-${String(fire.getUTCDate()).padStart(2, '0')} ${String(fire.getUTCHours()).padStart(2, '0')}:${String(fire.getUTCMinutes()).padStart(2, '0')}`
    throw new EventCreateError(422, `提前 ${reminder.leadMinutes} 分钟（${formatted}）已过，跳过`)
  }
  const expectedStart = new Date(fireUtc)
  if (expectedStart.getTime() !== reminder.startAt.getTime()
    || reminder.cron !== `@once:${expectedStart.toISOString().replace('.000Z', '+00:00')}`)
    throw new EventCreateError(422, '活动提醒时间无效')
}
