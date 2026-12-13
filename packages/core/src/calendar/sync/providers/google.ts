import { CalendarSyncCursorExpired, type CalendarSyncReader, type ExternalCalendarChange, type ExternalEventTime } from '../contracts.js'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Google 日历响应格式无效')
  return value as Record<string, unknown>
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length ? value : undefined
}

function eventTime(value: unknown): ExternalEventTime {
  const time = record(value)
  if (typeof time.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(time.date)) return { date: time.date }
  if (typeof time.dateTime === 'string' && Number.isFinite(Date.parse(time.dateTime)))
    return { dateTime: time.dateTime, timeZone: optionalString(time.timeZone) }
  throw new Error('Google 日历事件时间无效')
}

function eventChange(value: unknown): ExternalCalendarChange {
  const event = record(value)
  const id = optionalString(event.id)
  if (!id) throw new Error('Google 日历事件标识无效')
  if (event.status === 'cancelled') return { type: 'delete', id }
  return { type: 'upsert', event: {
    id,
    title: optionalString(event.summary) ?? '无标题日程',
    description: optionalString(event.description),
    location: optionalString(event.location),
    start: eventTime(event.start),
    end: eventTime(event.end),
    revision: optionalString(event.etag),
  } }
}

/** 宿主提供当前连接的凭据和出站传输。 */
export function createGoogleCalendarReader(options: {
  token(signal: AbortSignal): Promise<string>
  request(url: URL, init: RequestInit): Promise<Response>
}): CalendarSyncReader & {
  listCalendars(signal: AbortSignal): Promise<Array<{ id: string; label: string; writable: boolean }>>
} {
  async function get(url: URL, signal: AbortSignal, cursor?: string) {
    const token = await options.token(signal)
    const response = await options.request(url, {
      signal,
      redirect: 'error',
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 410 && cursor) throw new CalendarSyncCursorExpired()
      throw new Error(`Google 日历读取失败（HTTP ${response.status}）`)
    }
    return record(await response.json())
  }
  return {
    async listCalendars(signal) {
      const url = new URL('https://www.googleapis.com/calendar/v3/users/me/calendarList')
      const calendars = new Map<string, { id: string; label: string; writable: boolean }>()
      const visited = new Set<string>()
      for (;;) {
        signal.throwIfAborted()
        const data = await get(url, signal)
        const items = data.items ?? []
        if (!Array.isArray(items)) throw new Error('Google 日历列表无效')
        for (const value of items) {
          const item = record(value)
          const id = optionalString(item.id)
          if (id && item.deleted !== true) calendars.set(id, {
            id,
            label: optionalString(item.summaryOverride) ?? optionalString(item.summary) ?? id,
            writable: item.accessRole === 'owner' || item.accessRole === 'writer',
          })
        }
        const page = optionalString(data.nextPageToken)
        if (!page) return [...calendars.values()]
        if (visited.has(page) || visited.size >= 100) throw new Error('Google 日历列表分页异常')
        visited.add(page)
        url.searchParams.set('pageToken', page)
      }
    },
    async read({ calendarId, cursor, page, signal }) {
      const url = new URL('https://www.googleapis.com/calendar/v3/')
      url.pathname += `calendars/${encodeURIComponent(calendarId)}/events`
      url.searchParams.set('singleEvents', 'true')
      url.searchParams.set('showDeleted', 'true')
      url.searchParams.set('maxResults', '1000')
      if (cursor) url.searchParams.set('syncToken', cursor)
      if (page) url.searchParams.set('pageToken', page)
      const data = await get(url, signal, cursor)
      const items = data.items ?? []
      if (!Array.isArray(items)) throw new Error('Google 日历事件列表无效')
      return {
        changes: items.map(eventChange),
        nextPage: optionalString(data.nextPageToken),
        nextCursor: optionalString(data.nextSyncToken),
      }
    },
  }
}
