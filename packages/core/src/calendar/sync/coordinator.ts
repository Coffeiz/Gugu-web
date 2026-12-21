import type { CalendarSyncTarget } from './contracts.js'

type Status = 'updated' | 'stale' | 'disconnected'
type Result = { status: Status }

export function createCalendarSyncCoordinator(publish: (target: CalendarSyncTarget) => Promise<unknown> | void) {
  const lifetime = new AbortController()
  const pending = new Map<string, Promise<Result>>()
  const failures = new Map<string, { count: number; retryAt: number }>()
  return {
    run(target: CalendarSyncTarget, work: (signal: AbortSignal) => Promise<Result>, signal: AbortSignal, automatic = false) {
      signal.throwIfAborted()
      lifetime.signal.throwIfAborted()
      const key = JSON.stringify([target.ownerId, target.connectionId, target.calendarId])
      const current = pending.get(key)
      if (current) return current
      if (automatic && (failures.get(key)?.retryAt ?? 0) > Date.now())
        return Promise.resolve<Result>({ status: 'stale' })
      const executionSignal = AbortSignal.any([signal, lifetime.signal])
      const task = Promise.resolve().then(async () => {
        executionSignal.throwIfAborted()
        const result = await work(executionSignal)
        failures.delete(key)
        if (result.status === 'updated') await Promise.resolve().then(() => publish(target)).catch(() => {})
        return result
      }).catch(error => {
        if (!executionSignal.aborted) {
          const count = Math.min(6, (failures.get(key)?.count ?? 0) + 1)
          if (failures.size >= 2048 && !failures.has(key)) failures.delete(failures.keys().next().value!)
          failures.set(key, { count, retryAt: Date.now() + Math.min(60, 2 ** count) * 60_000 })
        }
        throw error
      }).finally(() => pending.delete(key))
      pending.set(key, task)
      return task
    },
    async close() {
      lifetime.abort()
      await Promise.allSettled([...pending.values()])
      failures.clear()
    },
  }
}
