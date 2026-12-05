import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import { DESKTOP_CHANNELS, type DesktopNotification } from '@gugu/core/desktop'
import { DesktopError } from '../core-host.js'
import type { createRemoteSessionStore } from './store.js'

function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function isNotice(value: unknown): value is DesktopNotification {
  const item = record(value)
  return positiveId(item.id) && typeof item.title === 'string' && typeof item.content === 'string' &&
    typeof item.unread === 'boolean' && typeof item.time === 'string' && Number.isFinite(Date.parse(item.time)) &&
    (item.source === undefined || item.source === 'system' || item.source === 'scheduled_task')
}

export function createRemoteNotificationHandlers(store: Pick<ReturnType<typeof createRemoteSessionStore>, 'read'>, request = fetch) {
  return {
    [DESKTOP_CHANNELS.remoteNotifications]: async (input: unknown) => {
      const command = record(input)
      if (command.action !== 'count' && command.action !== 'list' &&
          !(command.action === 'read' && typeof command.scope === 'string' && Array.isArray(command.ids) &&
            command.ids.length >= 1 && command.ids.length <= 2000 && command.ids.every(positiveId)) &&
          !(command.action === 'dismiss' && typeof command.scope === 'string' && (command.id === undefined || positiveId(command.id))))
        throw new DesktopError('invalid_request', '通知请求无效')
      const mutation = command.action === 'read' || command.action === 'dismiss'
      const session = await store.read()
      const send = session && (session.provider === 'official-saas' || session.taskNoticeSync) && bindRemoteSession(request)(session)
      if (!session || !send) {
        if (mutation) throw new DesktopError('session_changed', '远程账号已切换')
        return null
      }
      const scope = JSON.stringify([session.origin, session.accountId])
      if (mutation && command.scope !== scope) throw new DesktopError('session_changed', '远程账号已切换')
      const path = command.action === 'dismiss' ? (command.id === undefined ? '' : '/' + command.id) :
        command.action === 'count' ? '/unread-count' + (command.systemOnly === true ? '?source=system' : '') : command.action === 'read' ? '/read' : '?limit=2000'
      const response = await send('/api/v1/notifications' + path, {
        signal: AbortSignal.timeout(12_000),
        ...(command.action === 'read' ? {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: command.ids }),
        } : command.action === 'dismiss' ? { method: 'DELETE' } : {}),
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        if (response.status === 404 && !mutation) return null
        throw new DesktopError('storage_error', '无法读取或更新 SaaS 通知')
      }
      const body = await readRemoteJson(response, 8 * 1024 * 1024)
      const current = await store.read()
      if (current?.token !== session.token || current?.origin !== session.origin || current?.accountId !== session.accountId)
        throw new DesktopError('session_changed', '远程账号已切换')
      if (mutation) return null
      if (command.action === 'count') {
        const { count } = record(body)
        if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) return { count }
      } else if (Array.isArray(body) && body.length <= 2000 && body.every(isNotice)) {
        return { scope, notices: body }
      }
      throw new DesktopError('invalid_response', '服务器返回的通知数据无效')
    },
  }
}
