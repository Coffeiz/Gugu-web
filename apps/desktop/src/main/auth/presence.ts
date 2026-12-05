import { bindRemoteSession } from '@gugu/auth/client'
import type { createRemoteSessionStore } from './store.js'

export function startDesktopPresence(store: ReturnType<typeof createRemoteSessionStore>, fetch: typeof globalThis.fetch, canSend = () => true) {
  let pending = false
  let stopped = false
  async function tick() {
    if (stopped || pending || !canSend()) return
    pending = true
    try {
      const session = await store.read()
      if (stopped || !canSend() || session?.provider !== 'official-saas') return
      const send = bindRemoteSession(fetch)(session)
      if (!send) return
      const response = await send('/api/v1/auth/presence', {
        method: 'POST',
        headers: { 'X-Gugu-Desktop-Platform': process.platform },
        signal: AbortSignal.timeout(5_000),
      })
      await response.body?.cancel()
    } catch { /* 暂时离线时等待下一个在线信号。 */ }
    finally { pending = false }
  }
  const unsubscribe = store.onChange(() => void tick())
  const timer = setInterval(() => void tick(), 60_000)
  timer.unref()
  void tick()
  return () => { stopped = true; unsubscribe(); clearInterval(timer) }
}
