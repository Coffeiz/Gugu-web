import type { components } from '@/types/api'
import { del, get, patch, post, type RequestMeta } from '@/api/client'

type Schemas = components['schemas']

type EventTime = { date: string } | { dateTime: string; timeZone?: string }
export interface ExternalCalendarEvent {
  id: string
  title: string
  description?: string
  location?: string
  start: EventTime
  end: EventTime
}

export interface CalendarImportRequest { source: string; timeZone: string; preview: boolean }
export interface CalendarImportResult {
  count: number
  from: string | null
  to: string | null
  imported: number
  skipped: number
}

const syncBase = '/calendar/sync'
const connection = (id: string) => `${syncBase}/connections/${encodeURIComponent(id)}`
export const calendarSyncApi = {
  subscribeFeed: (label: string, url: string) => post<{ id: string }>(`${syncBase}/feeds`, { label, url }),
  status: () => get<{ google: boolean; ics?: boolean; eventkit?: boolean }>(`${syncBase}/status`),
  authorize: () => post<{ authorizationUrl: string }>(`${syncBase}/google/authorize`, {}),
  complete: (code: string, state: string) => post<{ id: string }>(`${syncBase}/google/complete`, { code, state }),
  connections: () => get<Array<{ id: string; label: string; provider: 'google' | 'eventkit' | 'ics' }>>(`${syncBase}/connections`),
  calendars: (id: string, discover = false) => get<{
    selected: Array<{ calendar_id: string; label: string; synced_at: string | null }>
    available: Array<{ id: string; label: string }>
  }>(`${connection(id)}/calendars${discover ? '?discover=1' : ''}`),
  select: (id: string, calendarId: string) => post(`${connection(id)}/select`, { calendarId }),
  unselect: (id: string, calendarId: string) => post<{ changed: boolean }>(`${connection(id)}/unselect`, { calendarId }),
  refresh: (id: string, calendarId: string) => post(`${connection(id)}/refresh`, { calendarId }),
  disconnect: (id: string) => del(connection(id)),
  events: (id: string, calendarId: string, after?: string) => get<{ events: ExternalCalendarEvent[]; nextPage: string | null }>(
    `${connection(id)}/events?${new URLSearchParams({ calendarId, ...(after ? { after } : {}) })}`,
  ),
}

export const eventsApi = {
  importIcs: (input: CalendarImportRequest) => post<CalendarImportResult>('/events/import-ics', input),
  list: (year: number, month: number) => get<Schemas['EventResponse'][]>(`/events?year=${year}&month=${month}`),
  get: (id: number) => get<Schemas['EventResponse']>(`/events/${id}`),
  create: (data: Schemas['EventCreate'], idempotencyKey?: string) =>
    post<Schemas['EventResponse']>(
      '/events', data, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined,
    ),
  update: (id: number, data: Schemas['EventUpdate'], meta?: RequestMeta) =>
    patch<Schemas['EventResponse']>(`/events/${id}`, data, meta),
  delete: (id: number, version: number, meta?: RequestMeta) =>
    del(`/events/${id}?version=${version}`, meta),
}
