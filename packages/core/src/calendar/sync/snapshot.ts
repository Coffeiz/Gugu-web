import { randomUUID } from 'node:crypto'
import type { CalendarSyncStore, CalendarSyncTarget, ExternalCalendarEvent } from './contracts.js'

/** 快照型来源只在完整读取成功后替换镜像。 */
export async function pullCalendarSnapshot(
  store: CalendarSyncStore,
  target: CalendarSyncTarget,
  read: (signal: AbortSignal) => Promise<readonly ExternalCalendarEvent[]>,
  signal: AbortSignal,
): Promise<'updated' | 'stale' | 'disconnected'> {
  signal.throwIfAborted()
  const previous = await store.snapshot(target)
  if (!previous) return 'disconnected'
  const events = await read(signal)
  signal.throwIfAborted()
  return await store.commit(target, {
    revision: previous.revision,
    replace: true,
    cursor: randomUUID(),
    changes: events.map(event => ({ type: 'upsert', event })),
  }) ? 'updated' : 'stale'
}
