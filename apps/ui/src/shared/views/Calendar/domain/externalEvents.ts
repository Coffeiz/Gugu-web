import type { ExternalCalendarEvent } from '@/api/calendar'
import { browserDayKey } from '@/utils/dateAttribution'
import type { CalendarRenderItem } from './calendarTypes'

export function externalEventRows(events: ExternalCalendarEvent[], source: string, identity: string, provider?: NonNullable<CalendarRenderItem['external']>['provider']): CalendarRenderItem[] {
  return events.flatMap(event => {
    const start = 'date' in event.start ? new Date(event.start.date + 'T00:00:00') : new Date(event.start.dateTime)
    const end = 'date' in event.end ? new Date(event.end.date + 'T00:00:00') : new Date(event.end.dateTime)
    if (!Number.isFinite(+start) || !Number.isFinite(+end) || end < start) return []
    const allDay = 'date' in event.start
    const clock = (date: Date) => [date.getHours(), date.getMinutes()].map(value => String(value).padStart(2, '0')).join(':')
    const rows: CalendarRenderItem[] = []
    for (const day = new Date(start.getFullYear(), start.getMonth(), start.getDate()); day < end || !rows.length; day.setDate(day.getDate() + 1)) {
      if (rows.length >= 400) break
      const date = browserDayKey(day)
      const id = JSON.stringify(['external', identity, event.id, date])
      rows.push({
        id, _uid: id, date, name: event.title, calendarType: 'event', accent: '#52877e',
        time: allDay ? undefined : date === browserDayKey(start) ? clock(start) : '00:00',
        endTime: allDay ? undefined : date === browserDayKey(end) ? clock(end) : '24:00',
        description: event.description,
        external: { source, provider, location: event.location },
      })
    }
    return rows
  })
}
