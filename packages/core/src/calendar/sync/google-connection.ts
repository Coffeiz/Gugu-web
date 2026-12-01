import { CoreError } from '../../contracts/index.js'
import { createGoogleCalendarReader } from './providers/google.js'
import { pullExternalCalendar } from './service.js'
import type { createCalendarSyncStore } from './store.js'

/** 宿主完成授权并保存凭据后，通过此入口管理用户选择的 Google 日历。 */
export function createGoogleCalendarConnection(options: {
  store: ReturnType<typeof createCalendarSyncStore>
  token(ownerId: string, connectionId: string, signal: AbortSignal): Promise<string>
  request(url: URL, init: RequestInit): Promise<Response>
}) {
  async function reader(ownerId: string, connectionId: string) {
    const connections = await options.store.listConnections(ownerId)
    if (!connections.some(connection => connection.id === connectionId && connection.provider === 'google'))
      throw new CoreError('not_found', 'Google 日历连接不存在')
    return createGoogleCalendarReader({
      token: signal => options.token(ownerId, connectionId, signal),
      request: options.request,
    })
  }

  return {
    async listCalendars(ownerId: string, connectionId: string, signal: AbortSignal) {
      return (await reader(ownerId, connectionId)).listCalendars(signal)
    },
    async selectCalendar(ownerId: string, connectionId: string, calendarId: string, signal: AbortSignal) {
      const source = await reader(ownerId, connectionId)
      const calendars = await source.listCalendars(signal)
      const selected = calendars.find(calendar => calendar.id === calendarId)
      if (!selected) throw new CoreError('not_found', 'Google 日历不存在或不可访问')
      const target = { ownerId, connectionId, calendarId }
      signal.throwIfAborted()
      if (!await options.store.selectCalendar(target, selected.label))
        throw new CoreError('not_found', 'Google 日历连接不存在')
      return pullExternalCalendar(options.store, source, target, signal)
    },
    async syncCalendar(ownerId: string, connectionId: string, calendarId: string, signal: AbortSignal) {
      return pullExternalCalendar(options.store, await reader(ownerId, connectionId), { ownerId, connectionId, calendarId }, signal)
    },
  }
}
