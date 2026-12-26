import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import { DESKTOP_CHANNELS, type DesktopNotification } from '@gugu/core/desktop'
import { DesktopError } from '../../core-host.js'
import { createEncryptedDesktopStore, type createRemoteSessionStore } from './store.js'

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

type Snapshot = { scope: string; notices: DesktopNotification[] }

export function createRemoteNotificationCache(directory: string, encryption: Parameters<typeof createEncryptedDesktopStore>[2]) {
  return createEncryptedDesktopStore<Snapshot>(directory, 'remote-notifications', encryption, value => {
    const { scope, notices } = record(value)
    if (typeof scope !== 'string' || !Array.isArray(notices) || notices.length > 2000 || !notices.every(isNotice))
      throw new TypeError('本地通知快照无效')
    return { scope, notices }
  }, { onUnreadable: 'reset' })
}

export function createRemoteNotificationHandlers(store: Pick<ReturnType<typeof createRemoteSessionStore>, 'read'>, request = fetch,
  disk?: ReturnType<typeof createRemoteNotificationCache>) {
  let cached: Snapshot | null = null
  let pending: Promise<unknown> = Promise.resolve()
  const readSnapshot = () => disk ? disk.read() : Promise.resolve(cached)
  const writeSnapshot = async (snapshot: Snapshot | null) => {
    if (disk) {
      if (snapshot) await disk.write(snapshot)
      else await disk.clear()
    } else cached = snapshot
  }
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
      const send = session && (session.provider === 'managed' || session.taskNoticeSync) && bindRemoteSession(request)(session)
      if (!session || !send) {
        if (mutation) throw new DesktopError('session_changed', '远程账号已切换')
        return null
      }
      const scope = JSON.stringify([session.origin, session.accountId])
      const sameSession = async () => {
        const current = await store.read()
        return current?.token === session.token && current.origin === session.origin && current.accountId === session.accountId
          && current.provider === session.provider && (current.provider === 'managed' || current.taskNoticeSync === true)
      }
      const readCache = async () => {
        const snapshot = await readSnapshot()
        return snapshot?.scope === scope && await sameSession() ? snapshot : null
      }
      if (command.action === 'list' && command.cachedOnly === true) return readCache()
      if (mutation && command.scope !== scope) throw new DesktopError('session_changed', '远程账号已切换')
      const isRead = command.action === 'list' || command.action === 'count'
      const readOffline = async () => {
        const snapshot = await readCache()
        if (command.action !== 'count' || !snapshot) return snapshot
        return { count: snapshot.notices.filter(item => item.unread &&
          (command.systemOnly !== true || (item.source ?? 'system') === 'system')).length }
      }
      // 本地读取绕开网络队列。列表刷新和写操作串行，避免较早的列表覆盖已读或删除。
      const result = pending.then(async () => {
        if (!await sameSession()) throw new DesktopError('session_changed', '远程账号已切换')
        const path = command.action === 'dismiss' ? (command.id === undefined ? '' : '/' + command.id) :
          command.action === 'count' ? '/unread-count' + (command.systemOnly === true ? '?source=system' : '') : command.action === 'read' ? '/read' : '?limit=2000'
        const response = await send('/api/v1/notifications' + path, {
          signal: AbortSignal.timeout(12_000),
          ...(command.action === 'read' ? {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: command.ids }),
          } : command.action === 'dismiss' ? { method: 'DELETE' } : {}),
        }).catch(async error => {
          if (isRead && await sameSession()) return null
          throw error
        })
        if (!response) return readOffline()
        if (!response.ok) {
          await response.body?.cancel().catch(() => {})
          if (!await sameSession()) throw new DesktopError('session_changed', '远程账号已切换')
          if (isRead && (response.status >= 500 || response.status === 429 || response.status === 408)) return readOffline()
          if ([401, 403, 404].includes(response.status) && await readCache()) await writeSnapshot(null)
          if (response.status === 404 && !mutation) return null
          throw new DesktopError('storage_error', '无法读取或更新远程通知')
        }
        let body: unknown
        try {
          body = await readRemoteJson(response, 8 * 1024 * 1024)
        } catch (error) {
          if (isRead && error instanceof Error && ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)
            && await sameSession()) return readOffline()
          throw error
        }
        if (!await sameSession()) throw new DesktopError('session_changed', '远程账号已切换')
        if (mutation) {
          const snapshot = await readCache()
          if (snapshot) {
            const ids = command.ids as number[] | undefined
            const notices = command.action === 'dismiss'
              ? snapshot.notices.filter(item => command.id !== undefined && item.id !== command.id)
              : snapshot.notices.map(item => ids?.includes(item.id) ? { ...item, unread: false } : item)
            await writeSnapshot({ scope, notices })
          }
          return null
        }
        if (command.action === 'count') {
          const { count } = record(body)
          if (typeof count === 'number' && Number.isSafeInteger(count) && count >= 0) return { count }
        } else if (Array.isArray(body) && body.length <= 2000 && body.every(isNotice)) {
          const notices = body.map(({ id, title, content, unread, time, source }) => ({ id, title, content, unread, time, source }))
          const snapshot = { scope, notices }
          await writeSnapshot(snapshot)
          if (!await sameSession()) throw new DesktopError('session_changed', '远程账号已切换')
          return snapshot
        }
        throw new DesktopError('invalid_response', '服务器返回的通知数据无效')
      })
      pending = result.catch(() => {})
      return result
    },
  }
}
