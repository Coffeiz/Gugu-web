import ICAL from 'ical.js'
import { CoreError } from '../../../contracts/index.js'
import type { ExternalCalendarEvent, ExternalEventTime } from '../contracts.js'

type IcalTime = InstanceType<typeof ICAL.Time>
type IcalEvent = InstanceType<typeof ICAL.Event>
type IcalComponent = InstanceType<typeof ICAL.Component>
const cap = 20_000

function invalid() {
  return new CoreError('invalid_request', '日历订阅包含无法解析的事件')
}

function eventTime(time: IcalTime, fallbackZone: string, tzid?: string): ExternalEventTime {
  if (time.isDate) return { date: time.toString() }
  if (time.zone.tzid !== 'floating') return {
    dateTime: time.toJSDate().toISOString(), timeZone: time.zone.tzid,
  }
  const timeZone = tzid ?? fallbackZone
  const temporal = (globalThis as unknown as { Temporal: {
    PlainDateTime: { from(value: string): { toZonedDateTime(zone: string): { epochMilliseconds: number } } }
  } }).Temporal
  const milliseconds = temporal.PlainDateTime.from(time.toString()).toZonedDateTime(timeZone).epochMilliseconds
  return { dateTime: new Date(milliseconds).toISOString(), timeZone }
}

function zone(component: IcalComponent, field: string) {
  const value = component.getFirstProperty(field)?.getParameter('tzid')
  return typeof value === 'string' ? value : undefined
}

export function parseCalendarFeed(source: string, options: {
  from: Date
  to: Date
  timeZone: string
  signal?: AbortSignal
}): ExternalCalendarEvent[] {
  const from = options.from.getTime(), to = options.to.getTime()
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 400 * 86_400_000)
    throw new CoreError('invalid_request', '订阅日历读取范围无效')
  return parseEvents(source, options, { from, to })
}

export function parseCalendarImport(source: string, timeZone: string): ExternalCalendarEvent[] {
  return parseEvents(source, { timeZone })
}

function parseEvents(source: string, options: { timeZone: string; signal?: AbortSignal },
  window?: { from: number; to: number }): ExternalCalendarEvent[] {
  const output = new Map<string, ExternalCalendarEvent>()
  const check = () => options.signal?.throwIfAborted()
  try {
    check()
    const calendar = new ICAL.Component(ICAL.parse(source))
    if (calendar.name !== 'vcalendar') throw invalid()
    const groups = new Map<string, IcalComponent[]>()
    const components = calendar.getAllSubcomponents('vevent')
    if (components.length > cap) throw invalid()
    for (const component of components) {
      const uid = component.getFirstPropertyValue('uid')
      if (typeof uid !== 'string' || !uid || uid.length > 1024) throw invalid()
      const group = groups.get(uid) ?? []
      group.push(component)
      groups.set(uid, group)
    }
    const stamp = (time: ExternalEventTime) => Date.parse('date' in time ? time.date : time.dateTime)
    const occurrenceKey = (time: IcalTime, tzid?: string) =>
      !window && time.zone.tzid === 'floating' && !tzid
        ? time.toString()
        : stamp(eventTime(time, options.timeZone, tzid))
    function add(uid: string, item: IcalEvent, start: IcalTime, end: IcalTime, occurrence?: number | string) {
      if (item.component.getFirstPropertyValue('status') === 'CANCELLED') return
      const startTime = eventTime(start, options.timeZone, zone(item.component, 'dtstart'))
      const endTime = eventTime(end, options.timeZone, zone(item.component, 'dtend') ?? zone(item.component, 'dtstart'))
      if (window && (stamp(startTime) >= window.to ||
        (stamp(endTime) <= window.from && stamp(startTime) < window.from))) return
      const id = JSON.stringify([uid, occurrence ?? null])
      output.set(id, {
        id, start: startTime, end: endTime,
        title: item.summary || '无标题日程', description: item.description || undefined, location: item.location || undefined,
      })
      if (output.size > cap) throw invalid()
    }
    let iterations = 0
    for (const [uid, group] of groups) {
      check()
      const master = group.find(component => !component.hasProperty('recurrence-id'))
      const exceptions = group.filter(component => component.hasProperty('recurrence-id'))
      if (!master) {
        for (const component of exceptions) {
          if (component.getFirstPropertyValue('status') === 'CANCELLED') continue
          const item = new ICAL.Event(component)
          add(uid, item, item.startDate, item.endDate,
            occurrenceKey(item.recurrenceId, zone(component, 'recurrence-id')))
        }
        continue
      }
      if (master.getFirstPropertyValue('status') === 'CANCELLED') continue
      const cancelled = new Set<number>()
      const liveExceptions = exceptions.filter(component => {
        if (component.getFirstPropertyValue('status') !== 'CANCELLED') return true
        const event = new ICAL.Event(component)
        cancelled.add(stamp(eventTime(event.recurrenceId, options.timeZone, zone(component, 'recurrence-id') ?? zone(master, 'dtstart'))))
        return false
      })
      const item = new ICAL.Event(master, { exceptions: liveExceptions })
      if (!item.isRecurring()) {
        add(uid, item, item.startDate, item.endDate)
        continue
      }
      const iterator = item.iterator()
      // 导入时以系列开始时间为基准，保证同一文件的预览及重试范围稳定。
      const recurrenceEnd = window?.to ?? stamp(eventTime(item.startDate, options.timeZone, zone(master, 'dtstart'))) + 366 * 86_400_000
      for (let occurrence = iterator.next(); occurrence; occurrence = iterator.next()) {
        check()
        if (++iterations > 150_000) throw invalid()
        const occurrenceStamp = stamp(eventTime(occurrence, options.timeZone, zone(master, 'dtstart')))
        if (occurrenceStamp >= recurrenceEnd) break
        if (cancelled.has(occurrenceStamp)) continue
        const detail = item.getOccurrenceDetails(occurrence)
        add(uid, detail.item, detail.startDate, detail.endDate, occurrenceKey(occurrence, zone(master, 'dtstart')))
      }
      for (const component of liveExceptions) {
        const exception = new ICAL.Event(component)
        const tzid = zone(component, 'recurrence-id') ?? zone(master, 'dtstart')
        const occurrence = stamp(eventTime(exception.recurrenceId, options.timeZone, tzid))
        if (window || occurrence < recurrenceEnd)
          add(uid, exception, exception.startDate, exception.endDate, occurrenceKey(exception.recurrenceId, tzid))
      }
    }
    return [...output.values()]
  } catch (error) {
    check()
    if (error instanceof CoreError) throw error
    throw invalid()
  }
}
