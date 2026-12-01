import { CalendarSyncCursorExpired, type CalendarSyncReader, type CalendarSyncStore, type CalendarSyncTarget, type ExternalCalendarChange } from './contracts.js'

/** 仅在完整读取成功后推进游标。提交失败时由宿主重新调度。 */
export async function pullExternalCalendar(
  store: CalendarSyncStore,
  reader: CalendarSyncReader,
  target: CalendarSyncTarget,
  signal: AbortSignal,
): Promise<'updated' | 'stale' | 'disconnected'> {
  signal.throwIfAborted()
  const snapshot = await store.snapshot(target)
  if (!snapshot) return 'disconnected'

  let cursor = snapshot.cursor
  for (;;) {
    const changes = new Map<string, ExternalCalendarChange>()
    const visited = new Set<string>()
    let page: string | undefined
    try {
      do {
        signal.throwIfAborted()
        const result = await reader.read({ calendarId: target.calendarId, cursor, page, signal })
        for (const change of result.changes) {
          changes.set(change.type === 'upsert' ? change.event.id : change.id, change)
        }
        if (changes.size > 100_000 || visited.size >= 2_000) throw new Error('外部日历同步超出单次读取上限')
        if (result.nextPage) {
          if (visited.has(result.nextPage)) throw new Error('外部日历分页重复')
          visited.add(result.nextPage)
        } else {
          if (!result.nextCursor) throw new Error('外部日历缺少同步游标')
          signal.throwIfAborted()
          return await store.commit(target, {
            revision: snapshot.revision,
            replace: cursor === undefined,
            cursor: result.nextCursor,
            changes: [...changes.values()],
          }) ? 'updated' : 'stale'
        }
        page = result.nextPage
      } while (page)
    } catch (error) {
      if (cursor === undefined || !(error instanceof CalendarSyncCursorExpired)) throw error
      cursor = undefined
    }
  }
}
