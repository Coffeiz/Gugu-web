import { randomUUID } from 'node:crypto'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { expect, it, vi } from 'vitest'
import { createRemoteNotificationHandlers } from '../src/main/auth/notifications.js'
import { createDesktopSyncEvents } from '../src/main/auth/sync-events.js'

const origin = process.env.GUGU_NOTIFICATIONS_TEST_ORIGIN
const isolated = origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
  process.env.DATABASE_URL?.includes('host=%2Ftmp%2Fgugu-sync-e2e-')

it.skipIf(!isolated)('账号通知通过 SSE 到达桌面，重连补读并与网页共享已读状态', async () => {
  const username = 'desktop_notice_' + randomUUID().slice(0, 8)
  const password = randomUUID()
  async function post(path: string, data: unknown, token?: string) {
    return fetch(origin + '/api/v1/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(data),
    })
  }
  expect((await post('auth/register', { username, password, email: username + '@example.test' })).status).toBe(201)
  const { session } = await createRemoteAuthClient().login({ username, password, provider: 'official-saas', server: origin! }, randomUUID())
  const admin = await post('admin/auth/login', { username: process.env.ADMIN_USERNAME, password: process.env.ADMIN_PASSWORD })
  expect(admin.status).toBe(200)
  const { access_token } = await admin.json()
  const publish = async () => {
    const response = await post('admin/notifications/broadcast', { title: '合成桌面通知', bubble: false, persist: true }, access_token)
    expect(response.status).toBe(200)
    return (await response.json()).id as number
  }
  const request = createRemoteNotificationHandlers({ read: async () => session })[DESKTOP_CHANNELS.remoteNotifications]
  const changed = vi.fn()
  const status = vi.fn()
  const events = createDesktopSyncEvents(fetch, vi.fn(), status, changed)
  events.start(session)
  try {
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith(true))
    changed.mockClear()
    const id = await publish()
    await vi.waitFor(() => expect(changed).toHaveBeenCalled())
    const result = await request({ action: 'list' })
    expect(result).toMatchObject({ notices: [{ id, unread: true }] })
    if (!result || !('scope' in result)) throw new Error('桌面通知列表无账号范围')
    await expect(request({ action: 'read', ids: [id], scope: 'different-account' })).rejects.toMatchObject({ code: 'session_changed' })
    await request({ action: 'read', ids: [id], scope: result.scope })
    const web = await post('auth/login', { username, password })
    const { access_token: webToken } = await web.json()
    const unread = await fetch(origin + '/api/v1/notifications/unread-count', { headers: { Authorization: 'Bearer ' + webToken } })
    expect(await unread.json()).toEqual({ count: 0 })
    events.stop()
    const missed = await publish()
    events.start(session)
    await vi.waitFor(() => expect(status).toHaveBeenLastCalledWith(true))
    expect(await request({ action: 'list' })).toMatchObject({ notices: [{ id: missed, unread: true }, { id, unread: false }] })
    await request({ action: 'dismiss', scope: result.scope, id: missed })
    expect(await request({ action: 'list' })).toMatchObject({ notices: [{ id }] })
    await request({ action: 'dismiss', scope: result.scope })
    expect(await request({ action: 'list' })).toMatchObject({ notices: [] })
  } finally { events.stop() }
}, 20_000)
