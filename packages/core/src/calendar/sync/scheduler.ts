import type { CalendarSyncTarget } from './contracts.js'

type SyncResult = 'updated' | 'stale' | 'disconnected'

export const CALENDAR_BACKGROUND_SYNC_INTERVAL_MS = 60 * 60_000

/** 宿主管理启动、取消和对外发布。每轮串行处理，停止时等待在途任务退出。 */
export function startCalendarSyncScheduler(options: {
  scan(after?: CalendarSyncTarget): Promise<CalendarSyncTarget[]>
  sync(target: CalendarSyncTarget, signal: AbortSignal): Promise<SyncResult>
  publish(ownerId: string): Promise<unknown>
  report(error: unknown): void
  intervalMs?: number
}) {
  const controller = new AbortController()
  const interval = options.intervalMs ?? CALENDAR_BACKGROUND_SYNC_INTERVAL_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: Promise<void> | undefined

  async function cycle() {
    let after: CalendarSyncTarget | undefined
    const owners = new Set<string>()
    try {
      while (!controller.signal.aborted) {
        const targets = await options.scan(after)
        if (!targets.length) break
        for (const target of targets) {
          if (controller.signal.aborted) break
          const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)])
          try {
            if (await options.sync(target, signal) === 'updated') owners.add(target.ownerId)
          } catch (error) {
            if (!controller.signal.aborted) options.report(error)
          }
        }
        for (const owner of owners) {
          try { await options.publish(owner) } catch (error) { options.report(error) }
        }
        owners.clear()
        after = targets.at(-1)
      }
    } catch (error) {
      if (!controller.signal.aborted) options.report(error)
    }
  }

  function schedule(delay: number) {
    timer = setTimeout(() => {
      active = cycle().finally(() => {
        if (!controller.signal.aborted) schedule(interval)
      })
    }, delay)
    timer.unref()
  }
  schedule(interval)
  return {
    async close() {
      controller.abort()
      clearTimeout(timer)
      await active
    },
  }
}
