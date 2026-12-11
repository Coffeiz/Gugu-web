import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'

export function createDesktopCloudImage(sessions: { read(): Promise<RemoteSession | null> }, fetchRemote: typeof fetch) {
  const bind = bindRemoteSession(fetchRemote)
  const path = '/api/v1/desktop/image'
  async function current() {
    const session = await sessions.read()
    return session?.provider === 'managed' ? session : null
  }
  return {
    async configuration(signal?: AbortSignal) {
      const session = await current()
      const send = session && bind(session)
      if (!send) return null
      const response = await send(path, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3000)]) : AbortSignal.timeout(3000) })
      if (!response.ok) { await response.body?.cancel(); return null }
      const config = await response.json()
      if ((await current())?.token !== session.token) return null
      return config.available ? { managed: true, version: config.version, priceCny: config.priceCny } : null
    },
    async generate(body: Record<string, unknown>, signal?: AbortSignal) {
      const session = await current()
      const send = session && bind(session)
      if (!send) throw new Error('请先登录咕咕云')
      const request: RequestInit = {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
      }
      const response = await send(path + '/generate', request).catch(async error => {
        signal?.throwIfAborted()
        if ((await current())?.token !== session.token) throw error
        return send(path + '/generate', request)
      })
      const result = await response.json()
      if ((await current())?.token !== session.token) throw new Error('咕咕云账号已切换')
      if (!response.ok) throw new Error(result.error?.message ?? '咕咕云生图失败')
      return result
    },
  }
}
