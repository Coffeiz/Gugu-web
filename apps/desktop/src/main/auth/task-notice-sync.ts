import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../core-host.js'

type Core = { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
type Notice = { mutation_id: string; title: string; content: string; created_at: string }
const scope = (session: RemoteSession | null) => session && (session.provider === 'official-saas' || session.taskNoticeSync)
  ? JSON.stringify([session.origin, session.accountId]) : ''

export function createTaskNoticeSync(core: Core, request: typeof fetch, wake: () => void) {
  const local = <T>(session: RemoteSession | null, action: string, mutationId?: string) =>
    core.request<T>('notifications.sync.desktop', { account: scope(session), action, mutationId })
  return {
    async enabled(session: RemoteSession) {
      return (await local<{ enabled: boolean }>(session, 'status')).enabled
    },
    async configure(session: RemoteSession, enabled: boolean) {
      const state = await local<{ enabled: boolean }>(session, enabled ? 'enable' : 'disable')
      if (state.enabled) wake()
      return state.enabled
    },
    rebind: (session: RemoteSession | null) => local(session, 'rebind'),
    async push(session: RemoteSession) {
      const send = bindRemoteSession(request)(session)
      if (!send || !scope(session)) return
      for (let index = 0; index < 20; index++) {
        const notice = await local<Notice | null>(session, 'next')
        if (!notice) return
        const response = await send('/api/v1/notifications/desktop-tasks', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(8_000), body: JSON.stringify(notice),
        })
        if (!response.ok) {
          await response.body?.cancel().catch(() => {})
          throw new DesktopError('storage_error', '定时任务通知同步暂未完成')
        }
        const receipt = await readRemoteJson(response) as { ok?: unknown } | null
        if (receipt?.ok !== true) throw new DesktopError('invalid_response', '任务通知同步回执无效')
        await local(session, 'ack', notice.mutation_id)
      }
      wake()
    },
  }
}
