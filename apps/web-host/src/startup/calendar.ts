import type { Pool } from 'pg'
import type { SqlDataRuntime } from '@gugu/core/data'
import type { WebUiConfig } from '../config.js'
import type { createApp } from '../app.js'
import type { createWebRuntimeLog } from '../shared/log-files.js'
import type { createPublicAgentEgress } from '../adapters/network/safe-egress-proxy.js'
import type { RedisEventPublisher } from '../adapters/cache/redis-events.js'
import { createWebGoogleCalendarOAuth } from '../modules/calendar/sync/google-oauth.js'
import { createWebCalendarFeeds } from '../modules/calendar/sync/ics.js'
import { createCalendarSyncCoordinator, createCalendarSyncStore, createGoogleCalendarConnection, startCalendarSyncScheduler } from '@gugu/core/calendar'

export function createWebCalendarSync(env: NodeJS.ProcessEnv, core: SqlDataRuntime, config: WebUiConfig,
  publisher: RedisEventPublisher, attachmentEgress: ReturnType<typeof createPublicAgentEgress>) {
  const clientId = env.GUGU_GOOGLE_CALENDAR_CLIENT_ID
  const clientSecret = env.GUGU_GOOGLE_CALENDAR_CLIENT_SECRET
  const redirectUri = env.GUGU_GOOGLE_CALENDAR_REDIRECT_URI
  const store = createCalendarSyncStore(core.db)
  const publishCalendarSync = (ownerId: string) => publisher.publishResourceChanged({ ownerId, resource: 'calendar', operation: 'refresh' })
  const base = {
    store,
    coordinator: createCalendarSyncCoordinator(target => publishCalendarSync(target.ownerId)),
    ics: createWebCalendarFeeds(store, config.secretKey, (url, signal) => attachmentEgress.open(url.toString(), signal)),
    async publish(ownerId: string) {
      await publishCalendarSync(ownerId)
    },
  }
  if (!clientId || !clientSecret || !redirectUri) return { ...base, oauth: undefined, google: undefined }
  const redirect = new URL(redirectUri)
  if (redirect.protocol !== 'https:' || redirect.username || redirect.password || redirect.hash)
    throw new Error('Google 日历 Web 回调地址无效')
  const request = (url: URL, init: RequestInit) => fetch(url, { ...init, redirect: 'error' })
  const oauth = createWebGoogleCalendarOAuth({ db: core.db, clientId, clientSecret, redirectUri, secretKey: config.secretKey, request })
  return {
    ...base,
    oauth,
    google: createGoogleCalendarConnection({ store, token: oauth.token, request }),
  }
}

export function registerCalendarSchedulers(app: ReturnType<typeof createApp>, calendarSync: ReturnType<typeof createWebCalendarSync>,
  pool: Pool, runtimeLog: ReturnType<typeof createWebRuntimeLog>) {
  const calendarSchedulers: ReturnType<typeof startCalendarSyncScheduler>[] = []
  app.addHook('onReady', async () => {
    for (const provider of ['ics', 'google'] as const) {
      if (provider === 'google' && !calendarSync.google) continue
      calendarSchedulers.push(startCalendarSyncScheduler({
        scan: after => calendarSync.store.scanSelectedCalendars(provider, after),
        async sync(target, signal) {
          const account = await pool.query("SELECT 1 FROM users WHERE id = $1 AND is_active = TRUE AND account_status = 'active'", [target.ownerId])
          if (!account.rows.length) return 'disconnected'
          signal.throwIfAborted()
          const result = await calendarSync.coordinator.run(target, async abort => ({
            status: provider === 'ics'
              ? await calendarSync.ics.refresh(target.ownerId, target.connectionId, abort)
              : await calendarSync.google?.syncCalendar(target.ownerId, target.connectionId, target.calendarId, abort) ?? 'disconnected',
          }), signal, true)
          return result.status
        },
        publish: async () => {},
        report: error => runtimeLog('calendar.sync_failed', { error }),
      }))
    }
  })
  app.addHook('preClose', async () => {
    await Promise.all([calendarSync.coordinator.close(), ...calendarSchedulers.map(scheduler => scheduler.close())])
  })
}
