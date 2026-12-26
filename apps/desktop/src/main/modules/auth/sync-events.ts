import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import type { SyncWake } from './project-sync.js'

export function createDesktopSyncEvents(request: typeof fetch, wake: (reason: SyncWake) => void, connected: (value: boolean) => void, notifications?: () => void, preferences?: () => void, memory?: () => void) {
  let connection: AbortController | undefined

  function stop() {
    connection?.abort()
    connection = undefined
    connected(false)
  }

  function start(session: RemoteSession | null) {
    stop()
    notifications?.()
    if (!session || (session.provider !== 'managed' && !session.projectSync && !session.preferenceSync && !session.memorySync)) return
    const send = bindRemoteSession(request)(session)
    if (!send) return
    const controller = new AbortController()
    connection = controller
    const { signal } = controller
    let timer: ReturnType<typeof setTimeout>
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    let backoff = 1_000

    async function connect() {
      try {
        const response = await send!('/api/v1/sync/events', { signal, headers: { Accept: 'text/event-stream' } })
        if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream') || !response.body) {
          await response.body?.cancel()
          return
        }
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let pending = ''
        let eventType = ''
        try {
          while (!signal.aborted) {
            const { done, value } = await reader.read()
            if (done) break
            pending += decoder.decode(value, { stream: true })
            const lines = pending.split('\n')
            pending = lines.pop() ?? ''
            if (pending.length > 4096) break
            for (const raw of lines) {
              if (signal.aborted) break
              const line = raw.replace(/\r$/, '')
              if (!line) { eventType = ''; continue }
              if (line.startsWith('event:')) { eventType = line.slice(6).trim(); continue }
              if (eventType) {
                if (line === 'data: refresh' && eventType === 'notifications') notifications?.()
                if (line === 'data: refresh' && eventType === 'preferences') preferences?.()
                if (line === 'data: refresh' && eventType === 'contacts') wake('pull-contacts')
                if (line === 'data: refresh' && eventType === 'memory') memory?.()
                continue
              }
              if (line === 'data: ready') {
                connected(true)
                backoff = 1_000
                wake('catch-up')
                notifications?.()
                preferences?.()
                memory?.()
              } else if (line === 'data: projects') wake('pull-projects')
              else if (line === 'data: workspace') wake('pull-workspace')
            }
          }
        } finally {
          await reader.cancel().catch(() => {})
          reader.releaseLock()
        }
      } catch { /* 断开时由定时同步兜底。 */ }
      finally {
        if (!signal.aborted) {
          connected(false)
          timer = setTimeout(() => void connect(), backoff)
          timer.unref()
          backoff = Math.min(backoff * 2, 30_000)
        }
      }
    }
    void connect()
  }
  return { start, stop }
}
