import { CoreError } from '../../../contracts/index.js'
import type { ProviderHttpResponse } from '@gugu/model-gateway/providers/contracts'
import type { CalendarSyncStore, CalendarSyncTarget } from '../contracts.js'
import { pullCalendarSnapshot } from '../snapshot.js'
import { parseCalendarFeed } from './ics-parser.js'

const maximumBytes = 4 * 1024 * 1024

export function normalizeCalendarFeedUrl(input: string): URL {
  if (!input.trim() || input.length > 4096) throw new CoreError('invalid_request', '日历订阅地址无效')
  let url: URL
  try { url = new URL(input.trim().replace(/^webcal:\/\//i, 'https://')) }
  catch { throw new CoreError('invalid_request', '日历订阅地址无效') }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash)
    throw new CoreError('invalid_request', '日历订阅需要 HTTPS 或 webcal 地址')
  return url
}

/** 宿主的出站传输须校验 DNS 和每次重定向的目标，并保持订阅地址脱敏。 */
export async function readCalendarFeed(
  input: string,
  open: (url: URL, signal: AbortSignal) => Promise<ProviderHttpResponse>,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted()
  const response = await open(normalizeCalendarFeedUrl(input), signal)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  const parts: string[] = []
  try {
    if (response.status < 200 || response.status >= 300 || Number(response.headers['content-length']) > maximumBytes)
      throw new CoreError('invalid_request', '日历订阅无法读取或文件过大')
    for await (const chunk of response.body) {
      signal.throwIfAborted()
      bytes += chunk.byteLength
      if (bytes > maximumBytes) throw new CoreError('invalid_request', '日历订阅文件过大')
      parts.push(decoder.decode(chunk, { stream: true }))
    }
    parts.push(decoder.decode())
  } finally {
    await Promise.resolve(response.cancel()).catch(() => {})
  }
  const source = parts.join('')
  if (!/^BEGIN:VCALENDAR\r?\n/i.test(source) || !/\r?\nEND:VCALENDAR\s*$/i.test(source))
    throw new CoreError('invalid_request', '订阅内容不是有效的 iCalendar')
  return source
}

export function syncCalendarFeed(options: {
  store: CalendarSyncStore
  target: CalendarSyncTarget
  url: string
  open: Parameters<typeof readCalendarFeed>[1]
  from: Date
  to: Date
  timeZone: string
  signal: AbortSignal
}) {
  return pullCalendarSnapshot(options.store, options.target, async signal => {
    const source = await readCalendarFeed(options.url, options.open, signal)
    return parseCalendarFeed(source, { from: options.from, to: options.to, timeZone: options.timeZone, signal })
  }, options.signal)
}
