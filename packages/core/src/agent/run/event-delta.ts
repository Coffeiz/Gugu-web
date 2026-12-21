import type { RunEvent, RunIdentity } from '../models.js'

export interface TokenCursor { displayId: string; sequence: number; base: number; length: number }
interface DecodedToken { displayId: string; sequence: number; text: string }

function tokenDisplay(event: RunEvent) {
  const { display, text } = event.payload
  if (event.type !== 'token' || typeof text !== 'string' || !display || typeof display !== 'object'
    || !('eventId' in display) || typeof display.eventId !== 'string') return
  return { display, displayId: display.eventId, chunk: text }
}

/** 保存一次正文增量，补读时还原现有的完整展示事件。 */
export function compactToken(event: RunEvent, offset: number | undefined, previous: TokenCursor | undefined) {
  const token = tokenDisplay(event)
  if (!token || !('text' in token.display) || typeof token.display.text !== 'string') {
    const display = event.payload.display
    const replacesText = display && typeof display === 'object' && 'eventId' in display && display.eventId === previous?.displayId
    return { event, cursor: replacesText ? undefined : previous }
  }
  const { text, ...display } = token.display
  const base = { displayId: token.displayId, sequence: event.sequence, length: text.length, base: event.sequence }
  const linked = previous?.displayId === token.displayId && previous.length === offset
  if (offset === undefined || offset + token.chunk.length !== text.length || !text.endsWith(token.chunk)
    || (offset !== 0 && !linked)) return { event, cursor: base }
  const cursor = linked ? { ...base, base: previous.base } : base
  return { cursor, event: { ...event, payload: { ...event.payload, display,
    textDelta: { offset, base: cursor.base, previous: linked ? previous.sequence : null } } } }
}

function restoreToken(event: RunEvent, prior?: DecodedToken) {
  const token = tokenDisplay(event)
  if (!token) return { event, decoded: prior }
  const { sqliteTextDelta: _previousFormat, textDelta: _currentFormat, ...payload } = event.payload
  const delta = textDelta(event)
  if (delta === undefined) {
    const text = 'text' in token.display ? token.display.text : undefined
    return { event, decoded: typeof text === 'string' ? { displayId: token.displayId, sequence: event.sequence, text } : prior }
  }
  const prefix = delta.previous === null ? '' : prior?.displayId === token.displayId && prior.sequence === delta.previous ? prior.text : undefined
  if (prefix === undefined || prefix.length !== delta.offset) throw new Error('桌面输出增量缺少有效前缀')
  const text = prefix + token.chunk
  return { event: { ...event, payload: { ...payload, display: { ...token.display, text } } },
    decoded: { displayId: token.displayId, sequence: event.sequence, text } }
}

function textDelta(event: RunEvent) {
  // 已写入的桌面日志使用旧字段名，读取时仍可还原。
  const delta = (event.payload.textDelta ?? event.payload.sqliteTextDelta) as { offset: number; base: number; previous: number | null } | undefined
  if (delta !== undefined && (!delta || !Number.isSafeInteger(delta.offset) || delta.offset < 0
    || !Number.isSafeInteger(delta.base) || delta.base < 1 || delta.base > event.sequence
    || (delta.previous === null ? delta.base !== event.sequence || delta.offset !== 0
      : !Number.isSafeInteger(delta.previous) || delta.previous < delta.base || delta.previous >= event.sequence)))
    throw new Error('桌面输出增量游标无效')
  return delta
}

/** 将持久增量还原为现有展示事件，缓存仅用于减少从中间游标补读时的解码。 */
export function createAgentEventReplay(cacheSize: number) {
  const cached = new Map<string, DecodedToken>()
  return async function* replay<Row>(identity: RunIdentity, rows: readonly Row[], decode: (row: Row) => RunEvent,
    readPrefix: (base: number, previous: number) => Promise<readonly Row[]>) {
    const key = JSON.stringify([identity.ownerId, identity.sessionId, identity.runId])
    let token = cached.get(key)
    for (const row of rows) {
      const event = decode(row)
      const delta = textDelta(event)
      if (delta && delta.previous !== null && token?.sequence !== delta.previous) {
        const prefix = await readPrefix(delta.base, delta.previous)
        token = undefined
        const displayId = tokenDisplay(event)?.displayId
        for (const saved of prefix) {
          const item = decode(saved)
          if (tokenDisplay(item)?.displayId === displayId) token = restoreToken(item, token).decoded
        }
      }
      const result = restoreToken(event, token)
      token = result.decoded
      yield result.event
      if (token && token.text.length <= 1024 * 1024) {
        cached.delete(key)
        cached.set(key, token)
        if (cached.size > cacheSize) cached.delete(cached.keys().next().value!)
      }
    }
  }
}
