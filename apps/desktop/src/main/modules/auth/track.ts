import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createEncryptedDesktopStore, type createRemoteSessionStore } from './store.js'

type Feature = 'project' | 'calendar' | 'note' | 'canvas'
type Operation = 'create' | 'update' | 'delete'
interface UsageEvent {
  eventId: string
  feature: Feature
  operation: Operation
  occurredAt: string
}
interface QueuedEvent {
  accountId: string
  origin: string
  event: UsageEvent
}
const actions = new Map<string, [Feature, Operation]>([
  ['projects.create', ['project', 'create']],
  ['projects.rename', ['project', 'update']],
  ['projects.board.create', ['project', 'create']],
  ['projects.board.update', ['project', 'update']],
  ['projects.board.delete', ['project', 'delete']],
  ['projects.board.restore', ['project', 'update']],
  ['calendar.create', ['calendar', 'create']],
  ['calendar.update', ['calendar', 'update']],
  ['calendar.delete', ['calendar', 'delete']],
  ['mind.notes.create', ['note', 'create']],
  ['mind.notes.update', ['note', 'update']],
  ['mind.notes.delete', ['note', 'delete']],
  ['mind.canvases.create', ['canvas', 'create']],
  ['mind.canvases.update', ['canvas', 'update']],
  ['mind.canvases.delete', ['canvas', 'delete']],
  ['mind.canvases.items.add', ['canvas', 'create']],
  ['mind.canvases.items.update', ['canvas', 'update']],
  ['mind.canvases.items.bring-to-front', ['canvas', 'update']],
  ['mind.canvases.items.delete', ['canvas', 'delete']],
  ['mind.canvases.notes.create', ['canvas', 'create']],
  ['mind.canvases.notes.update', ['canvas', 'update']],
  ['mind.canvases.relations.create', ['canvas', 'create']],
  ['mind.canvases.relations.delete', ['canvas', 'delete']],
  ['mind.ref.create', ['canvas', 'create']],
])
const retention = 7 * 86_400_000

function sameAccount(event: QueuedEvent, session: RemoteSession) {
  return event.accountId === session.accountId && event.origin === session.origin
}

export function createDesktopTrack(
  directory: string,
  encryption: Parameters<typeof createEncryptedDesktopStore>[2],
  sessions: ReturnType<typeof createRemoteSessionStore>,
  request: typeof fetch,
  enabled = false,
) {
  const store = createEncryptedDesktopStore<QueuedEvent[]>(directory, 'feature-usage-outbox', encryption, value => {
    if (!Array.isArray(value)) throw new Error('功能统计队列无效')
    return value
  }, { onUnreadable: 'reset' })
  const recentEdits = new Map<string, number>()
  let pending: Promise<unknown> = Promise.resolve()
  let uploading = false
  let flushAgain = false
  let consent = enabled ? new AbortController() : undefined
  let hasEvents = true
  let needsCleanup = false
  let lastAiActivity: string | undefined
  const aiActivityInFlight = new Set<string>()

  function withQueue<T>(action: (queue: QueuedEvent[]) => Promise<T>) {
    const result = pending.then(async () => {
      if (needsCleanup) {
        await store.clear()
        needsCleanup = false
      }
      const saved = await store.read() ?? []
      const now = Date.now()
      const queue = saved.filter(item => now - Date.parse(item.event.occurredAt) < retention)
      if (queue.length !== saved.length) await store.write(queue)
      const result = await action(queue)
      hasEvents = queue.length > 0
      return result
    })
    pending = result.catch(() => {})
    return result
  }

  function clearQueue() {
    needsCleanup = true
    void withQueue(async () => {}).catch(() => {})
  }

  async function flush() {
    const signal = consent?.signal
    if (!signal || !hasEvents) return
    if (uploading) {
      flushAgain = true
      return
    }
    uploading = true
    try {
      const session = await sessions.read()
      const batch = await withQueue(async queue => session?.provider === 'managed'
        ? queue.filter(item => sameAccount(item, session)).slice(0, 100) : [])
      if (!session || !batch.length || (await sessions.read())?.token !== session.token || signal.aborted) return
      const send = bindRemoteSession(request)(session)
      if (!send) return
      const response = await send('/api/v1/auth/desktop-feature-usage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events: batch.map(item => item.event) }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      })
      await response.body?.cancel()
      if (!response.ok || signal.aborted) return
      const ids = new Set(batch.map(item => item.event.eventId))
      await withQueue(async queue => {
        for (let index = queue.length - 1; index >= 0; index--) {
          const item = queue[index]!
          if (sameAccount(item, session) && ids.has(item.event.eventId)) queue.splice(index, 1)
        }
        await store.write(queue)
      })
    } catch { /* 下次连接时重新发送，服务端按事件 ID 去重。 */ }
    finally {
      uploading = false
      if (flushAgain) {
        flushAgain = false
        void flush()
      }
    }
  }

  const retry = setInterval(() => { void flush() }, 60_000)
  retry.unref()
  if (enabled) void flush()
  else clearQueue()

  return {
    setEnabled(value: boolean) {
      if (value === Boolean(consent)) return
      if (value) {
        consent = new AbortController()
        void flush()
      } else {
        consent?.abort()
        consent = undefined
        recentEdits.clear()
        lastAiActivity = undefined
        clearQueue()
      }
    },
    async uploadAiActivity(didUseAi: () => Promise<boolean>) {
      const signal = consent?.signal
      if (!signal) return
      try {
        const session = await sessions.read()
        if (session?.provider !== 'managed' || signal.aborted) return
        const key = JSON.stringify([session.origin, session.accountId, new Date().toISOString().slice(0, 10)])
        if (key === lastAiActivity || aiActivityInFlight.has(key)) return
        if (!await didUseAi() || (await sessions.read())?.token !== session.token || signal.aborted ||
            key === lastAiActivity || aiActivityInFlight.has(key)) return
        aiActivityInFlight.add(key)
        try {
          const response = await bindRemoteSession(request)(session)?.('/api/v1/auth/desktop-ai-activity', {
            method: 'POST',
            signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
          })
          if (response?.ok && !signal.aborted) lastAiActivity = key
          await response?.body?.cancel()
        } finally {
          aiActivityInFlight.delete(key)
        }
      } catch { /* 统计请求失败不影响 Agent 运行。 */ }
    },
    capture(method: string, params: Record<string, unknown>, eventId: string) {
      const signal = consent?.signal
      const action = actions.get(method)
      if (!signal || !action) return
      const sessionAtStart = sessions.read().catch(() => null)
      return async () => {
        const session = await sessionAtStart
        if (session?.provider !== 'managed' || signal.aborted) return
        const [feature, operation] = action
        const now = Date.now()
        await withQueue(async queue => {
          if (signal.aborted) return
          if (queue.some(item => sameAccount(item, session) && item.event.eventId === eventId)) return
          const resource = params.id ?? params.canvasId
          const coalesce = operation === 'update' && ['note', 'canvas'].includes(feature) && typeof resource === 'number'
          const key = coalesce ? JSON.stringify([session.origin, session.accountId, method, params.canvasId, resource]) : undefined
          if (key && now - (recentEdits.get(key) ?? 0) < 30_000) return
          if (queue.length >= 5000) queue.shift()
          queue.push({
            accountId: session.accountId, origin: session.origin,
            event: { eventId, feature, operation, occurredAt: new Date(now).toISOString() },
          })
          await store.write(queue)
          if (key) {
            for (const [id, time] of recentEdits) if (now - time >= 30_000) recentEdits.delete(id)
            recentEdits.set(key, now)
          }
        })
        void flush()
      }
    },
    stop() {
      consent?.abort()
      consent = undefined
      clearInterval(retry)
    },
  }
}
