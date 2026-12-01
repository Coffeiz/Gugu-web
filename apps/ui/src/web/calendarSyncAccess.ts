import { calendarSyncApi, eventsApi } from '@/api/calendar'
import type { CalendarSyncAccess } from '@/services/calendarSyncAccess'

export const webCalendarSyncAccess: CalendarSyncAccess = {
  importIcs: eventsApi.importIcs,
  subscribeFeed: calendarSyncApi.subscribeFeed,
  api: calendarSyncApi,
  openAuthorization(value) {
    const url = new URL(value)
    if (url.origin !== 'https://accounts.google.com') throw new Error('Google 日历授权地址无效')
    window.location.assign(url.toString())
  },
  consumeAuthorization() {
    const url = new URL(window.location.href)
    const state = url.searchParams.get('state')
    const code = url.searchParams.get('code')
    if (!state || (!code && !url.searchParams.has('error'))) return
    for (const param of ['state', 'code', 'scope', 'authuser', 'prompt', 'error', 'error_description', 'hd']) url.searchParams.delete(param)
    window.history.replaceState(window.history.state, '', url)
    return { state, code }
  },
}
