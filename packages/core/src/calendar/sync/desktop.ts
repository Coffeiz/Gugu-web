import { randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { CoreError, dataContext, type Fields } from '../../contracts/index.js'
import { createGoogleCalendarConnection } from './google-connection.js'
import { createCalendarSyncStore } from './store.js'
import { readCalendarFeed } from './providers/ics.js'
import { parseCalendarFeed } from './providers/ics-parser.js'
import { pullCalendarSnapshot } from './snapshot.js'
import { createNodeProviderTransport } from '@gugu/model-gateway/providers/transport/node'
import { openStreamedAgentGet } from '../../agent/tools/web/streamed-http-get.js'
import type { ExternalCalendarEvent } from './contracts.js'

export async function desktopCalendarSync<DB>(db: Kysely<DB>, rawOwner: string, params: Fields, signal: AbortSignal) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(10_000)])
  const ownerId = dataContext(rawOwner).ownerId
  const store = createCalendarSyncStore(db)
  function field(key: string, max = 4096) {
    const value = params[key]
    if (typeof value !== 'string' || !value || value.length > max) throw new CoreError('invalid_request', '日历同步参数无效')
    return value
  }
  async function readFeed(signal: AbortSignal) {
    const url = field('url')
    const transport = createNodeProviderTransport({ allowLocal: false, trustEnvironment: false })
    try {
      const source = await readCalendarFeed(url, (target, abort) => openStreamedAgentGet(transport, target.toString(), abort), signal)
      const now = Date.now(), day = 86_400_000
      return parseCalendarFeed(source, {
        from: new Date(now - 60 * day), to: new Date(now + 300 * day),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, signal,
      })
    } catch {
      signal.throwIfAborted()
      throw new CoreError('invalid_request', '无法读取 ICS 订阅，请检查公开 HTTPS 地址和日历内容')
    } finally { await transport.close() }
  }
  if (params.action === 'connections') return store.listConnections(ownerId)
  if (params.action === 'add-eventkit') {
    const existing = (await store.listConnections(ownerId)).find(item => item.provider === 'eventkit')
    return { id: existing?.id ?? await store.addConnection(ownerId, 'eventkit', 'Apple 系统日历') }
  }
  if (params.action === 'subscribe') {
    const label = field('label', 120).trim()
    if (!label) throw new CoreError('invalid_request', '请输入订阅名称')
    const sealedUrl = field('sealedGrant', 32_768)
    const events = await readFeed(signal)
    signal.throwIfAborted()
    return store.addFeed(ownerId, label, sealedUrl, events)
  }
  if (params.action === 'add') {
    const id = randomUUID(), grant = field('sealedGrant', 32_768)
    await db.transaction().execute(async tx => {
      await sql`INSERT INTO calendar_sync_connections(owner_id,id,provider,label) VALUES (${ownerId},${id},'google','Google Calendar')`.execute(tx)
      await sql`INSERT INTO calendar_sync_credentials(owner_id,connection_id,sealed_grant) VALUES (${ownerId},${id},${grant})`.execute(tx)
    })
    return { id }
  }
  const connectionId = field('connectionId')
  if (params.action === 'grant') {
    const result = await sql<{ sealed_grant: string }>`SELECT sealed_grant FROM calendar_sync_credentials
      WHERE owner_id=${ownerId} AND connection_id=${connectionId}`.execute(db)
    if (!result.rows[0]) throw new CoreError('not_found', 'Google 日历连接不存在')
    return result.rows[0].sealed_grant
  }
  if (params.action === 'save-grant') {
    await sql`UPDATE calendar_sync_credentials SET sealed_grant=${field('sealedGrant', 32_768)}
      WHERE owner_id=${ownerId} AND connection_id=${connectionId}`.execute(db)
    return null
  }
  if (params.action === 'disconnect') return { changed: await store.removeConnection(ownerId, connectionId) }
  if (params.action === 'refresh-feed') {
    const source = (await store.listConnections(ownerId)).find(item => item.id === connectionId)
    if (source?.provider !== 'ics') throw new CoreError('not_found', 'ICS 订阅不存在')
    return { status: await pullCalendarSnapshot(store, { ownerId, connectionId, calendarId: 'feed' }, readFeed, signal) }
  }
  const google = createGoogleCalendarConnection({
    store,
    token: async () => field('accessToken', 16_384),
    request: (url, init) => fetch(url, { ...init, redirect: 'error' }),
  })
  if (params.action === 'calendars') return {
    selected: await store.listCalendars(ownerId, connectionId),
    available: params.discover === true ? await google.listCalendars(ownerId, connectionId, signal) : [],
  }
  const calendarId = field('calendarId')
  const target = { ownerId, connectionId, calendarId }
  if (params.action === 'unselect') return { changed: await store.unselectCalendar(target) }
  if (params.action === 'events') return store.listEvents(target, params.after === undefined ? undefined : field('after'))
  if (params.action === 'prepare-eventkit' || params.action === 'save-eventkit') {
    const connection = (await store.listConnections(ownerId)).find(item => item.id === connectionId)
    if (connection?.provider !== 'eventkit') throw new CoreError('not_found', '系统日历连接不存在')
    if (params.action === 'prepare-eventkit') {
      if (params.label !== undefined) await store.selectCalendar(target, field('label', 512))
      return store.snapshot(target)
    }
    const { revision, events } = params
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || !Array.isArray(events))
      throw new CoreError('invalid_request', '系统日历快照无效')
    const entries = events as ExternalCalendarEvent[]
    return { status: await store.commit(target, {
      revision, cursor: randomUUID(), replace: true,
      changes: entries.map(event => ({ type: 'upsert', event })),
    }) ? 'updated' : 'stale' }
  }
  if (params.action === 'select') return { status: await google.selectCalendar(ownerId, connectionId, calendarId, signal) }
  if (params.action === 'refresh') return { status: await google.syncCalendar(ownerId, connectionId, calendarId, signal) }
  throw new CoreError('invalid_request', '日历同步操作无效')
}
