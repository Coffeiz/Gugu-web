import type { FastifyInstance } from 'fastify'
import { CoreError } from '@gugu/core'
import type { createCalendarSyncCoordinator, createCalendarSyncStore, createGoogleCalendarConnection } from '@gugu/core/calendar'
import type { UserFromRequest } from '../../../http/options.js'
import type { createWebGoogleCalendarOAuth } from './google-oauth.js'

export interface WebCalendarSync {
  oauth?: ReturnType<typeof createWebGoogleCalendarOAuth>
  google?: ReturnType<typeof createGoogleCalendarConnection>
  ics?: ReturnType<typeof import('./ics.js').createWebCalendarFeeds>
  store: ReturnType<typeof createCalendarSyncStore>
  coordinator: ReturnType<typeof createCalendarSyncCoordinator>
  publish(ownerId: string): Promise<unknown>
}

function field(input: unknown, key: string) {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined
  if (typeof value !== 'string' || !value.trim() || value.length > 4096) throw new CoreError('invalid_request', '日历同步参数无效')
  return value
}

export function registerCalendarSyncRoutes(app: FastifyInstance, user: UserFromRequest, sync: WebCalendarSync) {
  const base = '/api/v1/calendar/sync'
  const owner = (request: Parameters<UserFromRequest>[0]) => user(request).requestContext.data.ownerId
  const { oauth, google, ics } = sync
  if (oauth) {
    app.post(`${base}/google/authorize`, async request => oauth.begin(owner(request)))
    app.post(`${base}/google/complete`, async request => oauth.complete(owner(request),
      field(request.body, 'state'), field(request.body, 'code'), AbortSignal.timeout(30_000)))
  }
  if (ics) app.post(`${base}/feeds`, async request => {
    const ownerId = owner(request)
    const result = await ics.subscribe(ownerId, field(request.body, 'label'), field(request.body, 'url'), AbortSignal.timeout(45_000))
    await sync.publish(ownerId).catch(() => {})
    return result
  })
  app.get(`${base}/connections`, async request => sync.store.listConnections(owner(request)))
  app.get(`${base}/connections/:connectionId/calendars`, async request => {
    const id = field(request.params, 'connectionId'), ownerId = owner(request)
    const selected = await sync.store.listCalendars(ownerId, id)
    const discover = (request.query as Record<string, unknown> | undefined)?.discover === '1'
    return { selected, available: discover && google ? await google.listCalendars(ownerId, id, AbortSignal.timeout(30_000)) : [] }
  })
  app.post(`${base}/connections/:connectionId/select`, async request => {
    const ownerId = owner(request)
    if (!google) throw new CoreError('invalid_request', 'Google 日历尚未配置')
    const connectionId = field(request.params, 'connectionId'), calendarId = field(request.body, 'calendarId')
    return sync.coordinator.run({ ownerId, connectionId, calendarId }, async signal => ({
      status: await google.selectCalendar(ownerId, connectionId, calendarId, signal),
    }), AbortSignal.timeout(90_000))
  })
  app.post(`${base}/connections/:connectionId/unselect`, async request => {
    const ownerId = owner(request)
    const changed = await sync.store.unselectCalendar({
      ownerId, connectionId: field(request.params, 'connectionId'), calendarId: field(request.body, 'calendarId'),
    })
    if (changed) await sync.publish(ownerId).catch(() => {})
    return { changed }
  })
  app.post(`${base}/connections/:connectionId/refresh`, async request => {
    const ownerId = owner(request)
    const id = field(request.params, 'connectionId')
    const calendarId = field(request.body, 'calendarId')
    const source = (await sync.store.listConnections(ownerId)).find(item => item.id === id)
    const signal = AbortSignal.timeout(90_000)
    return sync.coordinator.run({ ownerId, connectionId: id, calendarId }, async abort => {
      if (source?.provider === 'ics' && ics && calendarId === 'feed') return { status: await ics.refresh(ownerId, id, abort) }
      if (source?.provider === 'google' && google) return { status: await google.syncCalendar(ownerId, id, calendarId, abort) }
      throw new CoreError('not_found', '日历连接不可用')
    }, signal)
  })
  app.get(`${base}/connections/:connectionId/events`, async request => {
    const query = request.query as Record<string, unknown>
    return sync.store.listEvents({
      ownerId: owner(request), connectionId: field(request.params, 'connectionId'), calendarId: field(query, 'calendarId'),
    }, query.after === undefined ? undefined : field(query, 'after'))
  })
  app.delete(`${base}/connections/:connectionId`, async request => {
    const ownerId = owner(request)
    const changed = await sync.store.removeConnection(ownerId, field(request.params, 'connectionId'))
    if (changed) await sync.publish(ownerId).catch(() => {})
    return { changed }
  })
}
