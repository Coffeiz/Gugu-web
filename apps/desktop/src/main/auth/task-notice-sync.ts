import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../core-host.js'

type Core = { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
type Notice = { mutation_id: string; title: string; content: string; created_at: string }
const scope = (session: RemoteSession | null) => session && (session.provider === 'official-saas' || session.taskNoticeSync)
  ? JSON.stringify([session.origin, session.accountId]) : ''

export function createTaskNoticeSync(core: Core, request: typeof fetch, wake: () => void, changed?: () => void) {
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
      if (!send || !scope(session) || !(await local<{ enabled: boolean }>(session, 'status')).enabled) return
      for (let index = 0; index < 20; index++) {
        const notice = await local<Notice | null>(session, 'next')
        if (!notice) break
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
        if (index === 19) wake()
      }
      const state = await send('/api/v1/notifications/desktop-tasks/read-state', { signal: AbortSignal.timeout(8_000) })
      if (!state.ok) {
        await state.body?.cancel().catch(() => {})
        if (state.status === 404 || state.status === 405) return
        throw new DesktopError('storage_error', '通知已读状态读取失败')
      }
      const states = await readRemoteJson(state, 256 * 1024)
      const result = await core.request<{ localChanged: boolean; remoteRead: number[] } | null>('notifications.sync.desktop', {
        account: scope(session), action: 'reconcile-reads', states,
      })
      if (result?.localChanged) changed?.()
      if (result?.remoteRead.length) {
        const response = await send('/api/v1/notifications/read', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: result.remoteRead }), signal: AbortSignal.timeout(8_000),
        })
        await response.body?.cancel().catch(() => {})
        if (!response.ok) throw new DesktopError('storage_error', '通知已读状态上传失败')
      }
    },
  }
}
