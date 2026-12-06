import { createHash } from 'node:crypto'
import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../../core-host.js'

export function createDesktopCloudVoice(sessions: { read(): Promise<RemoteSession | null> }, request: typeof fetch) {
  async function current() {
    const session = await sessions.read()
    if (!session || session.provider !== 'managed') return null
    const send = bindRemoteSession(request)(session)
    if (!send) return null
    const scope = createHash('sha256').update(JSON.stringify([session.origin, session.accountId])).digest('hex')
    return { session, send, scope }
  }

  async function availableScope() {
    try {
      const binding = await current()
      if (!binding) return null
      const response = await binding.send('/api/v1/desktop/voice', { signal: AbortSignal.timeout(3000) })
      if (!response.ok) { await response.body?.cancel(); return null }
      const { available } = await response.json() as { available?: unknown }
      const latest = await current()
      return available === true && latest?.scope === binding.scope ? binding.scope : null
    } catch { return null }
  }

  return {
    availableScope,
    async selected(scope: string | undefined) {
      return Boolean(scope && (await current())?.scope === scope)
    },
    async transcribe(scope: string, raw: Uint8Array, signal: AbortSignal) {
      const binding = await current()
      const unavailable = () => new DesktopError('model_unavailable', '咕咕云语音不可用，请检查登录状态或语音模型设置')
      if (binding?.scope !== scope) throw unavailable()
      try {
        const response = await binding.send('/api/v1/desktop/voice/transcribe', {
          method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ audio: Buffer.from(raw).toString('base64') }),
        })
        if (!response.ok) { await response.body?.cancel(); throw unavailable() }
        const { text } = await response.json() as { text?: unknown }
        const latest = await current()
        if (typeof text !== 'string' || latest?.scope !== scope || latest.session.token !== binding.session.token) throw unavailable()
        return text.slice(0, 8_000)
      } catch {
        signal.throwIfAborted()
        throw unavailable()
      }
    },
  }
}
export type DesktopCloudVoice = ReturnType<typeof createDesktopCloudVoice>
