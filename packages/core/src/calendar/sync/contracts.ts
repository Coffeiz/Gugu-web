export type CalendarSyncProvider = 'google' | 'eventkit' | 'ics'

export type ExternalEventTime =
  | { date: string }
  | { dateTime: string; timeZone?: string }

export interface ExternalCalendarEvent {
  id: string
  title: string
  description?: string
  location?: string
  start: ExternalEventTime
  end: ExternalEventTime
  revision?: string
}

export type ExternalCalendarChange =
  | { type: 'upsert'; event: ExternalCalendarEvent }
  | { type: 'delete'; id: string }

export interface CalendarSyncPage {
  changes: readonly ExternalCalendarChange[]
  nextPage?: string
  nextCursor?: string
}

export class CalendarSyncCursorExpired extends Error {}

export interface CalendarSyncReader {
  read(input: { calendarId: string; cursor?: string; page?: string; signal: AbortSignal }): Promise<CalendarSyncPage>
}

export interface CalendarSyncTarget {
  ownerId: string
  connectionId: string
  calendarId: string
}

export interface CalendarSyncStore {
  snapshot(target: CalendarSyncTarget): Promise<{ revision: number; cursor?: string } | null>
  commit(target: CalendarSyncTarget, input: {
    revision: number
    replace: boolean
    cursor: string
    changes: readonly ExternalCalendarChange[]
  }): Promise<boolean>
}
