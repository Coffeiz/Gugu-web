import { createHash } from 'node:crypto'
import { CoreError } from '../../contracts/index.js'
import { parseCalendarImport } from '../sync/providers/ics-parser.js'
import {
  createCalendarEvent, type EventCreatePublication, type EventCreateStore,
} from './event-create.js'

const dayMs = 86_400_000
const maxEntries = 500

export async function importCalendarFile(store: EventCreateStore, ownerId: string, value: unknown) {
  const invalid = (message: string) => new CoreError('invalid_request', message)
  if (typeof value !== 'object' || value === null) throw invalid('ICS 导入参数无效')
  const { source, timeZone, preview } = value as Record<string, unknown>
  if (typeof source !== 'string' || !source.trim() || Buffer.byteLength(source) > 100 * 1024 ||
      typeof timeZone !== 'string' || timeZone.length > 100 || typeof preview !== 'boolean')
    throw invalid('请选择不超过 100 KB 的 ICS 文件')
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
  } catch {
    throw invalid('日历时区无效')
  }
  const wallTime = (value: string) => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).map(part => [part.type, part.value]))
    return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
  }
  const entries: Array<{
    key: string
    input: { title: string; date: string; time: string | null; end_time: string | null; description: string | null }
  }> = []
  for (const event of parseCalendarImport(source.replace(/^\uFEFF/u, ''), timeZone)) {
    const start = 'date' in event.start ? { date: event.start.date, time: null } : wallTime(event.start.dateTime)
    const end = 'date' in event.end ? { date: event.end.date, time: null } : wallTime(event.end.dateTime)
    const startDay = Date.parse(start.date), endDay = Date.parse(end.date)
    if (!Number.isFinite(startDay) || !Number.isFinite(endDay) || endDay < startDay)
      throw invalid('ICS 活动日期无效')
    const lastDay = endDay > startDay && (end.time === null || end.time === '00:00') ? endDay - dayMs : endDay
    const description = [event.description, event.location && `地点：${event.location}`].filter(Boolean).join('\n') || null
    for (let day = startDay; day <= lastDay; day += dayMs) {
      if (entries.length >= maxEntries) throw invalid('每次最多导入 500 条活动，请拆分 ICS 文件')
      const key = 'ics:' + createHash('sha256').update(JSON.stringify([event.id, (day - startDay) / dayMs])).digest('hex')
      entries.push({
        key,
        input: {
          title: event.title, date: new Date(day).toISOString().slice(0, 10), description,
          time: start.time === null ? null : day === startDay ? start.time : '00:00',
          end_time: end.time === null ? null : day === endDay ? end.time : '00:00',
        },
      })
    }
  }
  entries.sort((left, right) => left.key.localeCompare(right.key))
  const dates = entries.map(entry => entry.input.date).sort()
  const summary = { count: entries.length, from: dates[0] ?? null, to: dates.at(-1) ?? null }
  if (preview || !entries.length) return { ...summary, imported: 0, skipped: 0 }
  const publications: EventCreatePublication[] = []
  await store.transaction(ownerId, async transaction => {
    const batchStore: EventCreateStore = {
      transaction: async (_ownerId, work) => work(transaction),
      publishCalendarEvent: async publication => { publications.push(publication) },
    }
    for (const { key, input } of entries)
      await createCalendarEvent(batchStore, { ownerId, input, idempotencyKey: key, idempotencyPayload: key })
  })
  for (const publication of publications) {
    try { await store.publishCalendarEvent(publication) }
    catch { /* 日历活动已提交。 */ }
  }
  return { ...summary, imported: publications.length, skipped: entries.length - publications.length }
}
