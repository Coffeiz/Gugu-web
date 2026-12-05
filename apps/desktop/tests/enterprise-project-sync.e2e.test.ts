import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { expect, it, vi } from 'vitest'
import { CoreHost } from '../src/main/core-host.js'
import { createDesktopPreferenceSync } from '../src/main/auth/preference-sync.js'
import { createDesktopProjectSync } from '../src/main/auth/project-sync.js'
import { createRemoteNotificationHandlers } from '../src/main/auth/notifications.js'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { createTaskNoticeSync } from '../src/main/auth/task-notice-sync.js'
import { createDesktopSyncEvents } from '../src/main/auth/sync-events.js'

const origin = process.env.GUGU_ENTERPRISE_SYNC_TEST_ORIGIN
const isolated = origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
  new URL(process.env.GUGU_WEBUI_DATABASE_URL ?? 'postgres://localhost').searchParams.get('host')?.startsWith('/tmp/gugu-enterprise-db.')
it.skipIf(!isolated)('WebHost 与桌面同步项目、工作区和任务通知', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-enterprise-sync-'))
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const desktop = await CoreHost.launch(process.execPath, entry, join(root, 'core.db'))
  const connected = vi.fn()
  const changed = vi.fn()
  const events = createDesktopSyncEvents(fetch, changed, connected)
  const browserEvents = new AbortController()
  try {
    const credentials = { username: 'enterprise_' + randomUUID().slice(0, 8), password: randomUUID() }
    const json = { 'Content-Type': 'application/json' }
    const register = await fetch(origin + '/api/v1/auth/register', {
      method: 'POST', headers: json, body: JSON.stringify({ ...credentials, email: credentials.username + '@example.test' }),
    })
    expect(register.ok, String(register.status)).toBe(true)
    const login = await fetch(origin + '/api/v1/auth/login', {
      method: 'POST', headers: { ...json, 'X-Auth-Transport': 'cookie' }, body: JSON.stringify(credentials),
    })
    expect(login.ok).toBe(true)
    const cookie = login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ')
    const csrf = /gugu_user_csrf_token=([^;]+)/.exec(cookie)?.[1]
    expect(csrf).toBeTruthy()
    const headers = { ...json, Cookie: cookie, 'X-CSRF-Token': csrf! }
    const { session } = await createRemoteAuthClient().login({ ...credentials, provider: 'self-hosted', server: origin! }, randomUUID())
    expect(session.projectSync).toBe(true)
    const sync = createDesktopProjectSync(desktop, fetch)
    expect((await sync(session, { action: 'enable-all' })).initialized).toBe(true)
    events.start(session)
    await vi.waitFor(() => expect(connected).toHaveBeenLastCalledWith(true))
    changed.mockClear()
    const project = await fetch(origin + '/api/v1/projects', {
      method: 'POST', headers, body: JSON.stringify({ name: '合成 WebHost 网页项目' }),
    })
    expect(project.status).toBe(201)
    await vi.waitFor(() => expect(changed).toHaveBeenCalled())
    await sync(session)
    const local = await desktop.request<{items: Array<{ id: number; version: number; name: string }>}>('projects.board.list', { collection: 'active', offset: 0 })
    const item = local.items.find(project => project.name === '合成 WebHost 网页项目')
    expect(item).toBeDefined()
    const live = await fetch(origin + '/api/v1/live/stream', { headers, signal: AbortSignal.any([browserEvents.signal, AbortSignal.timeout(5000)]) })
    expect(live.status).toBe(200)
    const stream = live.body!.getReader()
    await stream.read() // 连接确认后，再提交桌面修改。
    await desktop.request('projects.board.update', { id: item!.id, version: item!.version, fields: { name: '合成桌面更新' } })
    expect((await sync(session)).unavailable).toBeFalsy()
    const decoder = new TextDecoder()
    let frames = ''
    while (!frames.includes('"resource":"projects"')) {
      const chunk = await stream.read()
      if (chunk.done) break
      frames += decoder.decode(chunk.value, { stream: true })
    }
    expect(frames).toContain('"resource":"projects"')
    await stream.cancel()
    const web = await fetch(origin + '/api/v1/projects', { headers })
    expect(web.status).toBe(200)
    expect(await web.json()).toEqual(expect.arrayContaining([expect.objectContaining({ name: '合成桌面更新' })]))
    await desktop.request('projects.board.create', { fields: { name: '合成桌面新建项目' } }, randomUUID())
    expect((await sync(session)).unavailable).toBeFalsy()
    const webAfter = await fetch(origin + '/api/v1/projects', { headers })
    expect(await webAfter.json()).toEqual(expect.arrayContaining([expect.objectContaining({ name: '合成桌面新建项目' })]))
    expect(session.workspaceSync).toBe(true)
    expect(session.taskNoticeSync).toBe(true)
    const webApi = async (path: string, body?: object) => {
      const response = await fetch(origin + '/api/v1/' + path, { headers, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) })
      expect(response.ok, path + ' ' + response.status).toBe(true)
      return response.json()
    }
    changed.mockClear()
    await webApi('events', { title: '合成网页活动', date: '2027-01-02', type: 'event' })
    await webApi('mind/notes', { title: '合成网页笔记', contentMd: '网页正文' })
    const webCanvas = await webApi('mind/canvases', { title: '合成网页画布' })
    await webApi('mind/canvases/' + webCanvas.id + '/notes', { title: '合成画布卡片', contentMd: '画布正文', x: 20, y: 30 })
    await vi.waitFor(() => expect(changed).toHaveBeenCalled())
    expect((await sync(session)).workspace).toMatchObject({ initialized: true })
    const localNotes = await desktop.request<Array<{ title: string }>>('mind.notes.list')
    expect(localNotes).toEqual(expect.arrayContaining([expect.objectContaining({ title: '合成网页笔记' })]))
    const localCanvases = await desktop.request<Array<{ id: number; title: string }>>('mind.canvases.list')
    const mirrored = localCanvases.find(canvas => canvas.title === '合成网页画布')
    expect(mirrored).toBeDefined()
    expect(await desktop.request('mind.canvases.items.list', { canvasId: mirrored!.id }))
      .toEqual(expect.arrayContaining([expect.objectContaining({ node: expect.objectContaining({ title: '合成画布卡片' }) })]))
    await desktop.request('calendar.create', { title: '合成桌面活动', date: '2027-01-02' })
    await desktop.request('mind.notes.create', { title: '合成桌面笔记', contentMd: '桌面正文' })
    await desktop.request('mind.canvases.create', { title: '合成桌面画布' })
    expect((await sync(session)).workspace).toMatchObject({ initialized: true })
    const notes = await webApi('mind/notes')
    expect(Array.isArray(notes) ? notes : notes.items).toEqual(expect.arrayContaining([expect.objectContaining({ title: '合成桌面笔记' })]))
    const calendar = await webApi('events?year=2027&month=1')
    expect(Array.isArray(calendar) ? calendar : calendar.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '合成桌面活动' }), expect.objectContaining({ title: '合成网页活动' }),
    ]))
    expect(await webApi('mind/canvases')).toEqual(expect.arrayContaining([expect.objectContaining({ title: '合成桌面画布' })]))
    const notices = createTaskNoticeSync(desktop, fetch, vi.fn())
    expect(await notices.configure(session, true)).toBe(true)
    await desktop.request('schedules.create', { fields: { name: '合成桌面提醒', payload: 'WebHost 任务通知正文',
      schedule_kind: 'once', start_at: new Date(Date.now() + 500).toISOString(), channels: ['web'] } })
    await vi.waitFor(async () => {
      expect(await desktop.request('schedules.claim')).toEqual(expect.arrayContaining([expect.objectContaining({ name: '合成桌面提醒' })]))
    }, { timeout: 4000, interval: 100 })
    await notices.push(session)
    const noticeRows = await webApi('notifications')
    expect(noticeRows).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '合成桌面提醒', content: 'WebHost 任务通知正文', source: 'scheduled_task' }),
    ]))
    const remoteNotices = createRemoteNotificationHandlers({ read: async () => session })[DESKTOP_CHANNELS.remoteNotifications]
    expect(await remoteNotices({ action: 'count' })).toEqual({ count: 1 })
    expect(await remoteNotices({ action: 'count', systemOnly: true })).toEqual({ count: 0 })
    const remoteList = await remoteNotices({ action: 'list' })
    expect(remoteList && 'scope' in remoteList).toBe(true)
    if (!remoteList || !('scope' in remoteList)) throw new Error('WebHost 通知范围缺失')
    await remoteNotices({ action: 'read', ids: [noticeRows[0].id], scope: remoteList.scope })
    expect(await remoteNotices({ action: 'count' })).toEqual({ count: 0 })
    expect(await webApi('notifications')).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: noticeRows[0].id, unread: false }),
    ]))
    expect((await fetch(origin + '/api/v1/sync/workspace/pull', { headers })).status).toBe(403)
    expect((await fetch(origin + '/api/v1/sync/projects/pull')).status).toBe(401)
    await createRemoteAuthClient().logoutEnterprise(session)
    const revoked = await fetch(origin + '/api/v1/sync/projects/pull', { headers: { Authorization: 'Bearer ' + session.token } })
    expect(revoked.status).toBe(401)
    expect((await fetch(origin + '/api/v1/projects', { headers })).status).toBe(200)
  } finally {
    browserEvents.abort()
    events.stop()
    await desktop.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)

it.skipIf(!isolated)('WebHost 通用设置通过账号事件双向更新', async () => {
  const credentials = { username: 'prefs_' + randomUUID().slice(0, 8), password: randomUUID() }
  const api = (path: string, init?: RequestInit) => fetch(origin + '/api/v1/' + path, init)
  const json = { 'Content-Type': 'application/json' }
  const post = (path: string, body: object, headers?: Record<string, string>) =>
    api(path, { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify(body) })
  expect((await post('auth/register', { ...credentials, email: credentials.username + '@example.test' })).ok).toBe(true)
  const login = await post('auth/login', credentials, { 'X-Auth-Transport': 'cookie' })
  expect(login.ok).toBe(true)
  const cookie = login.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ')
  const csrf = /gugu_user_csrf_token=([^;]+)/.exec(cookie)?.[1]
  expect(csrf).toBeTruthy()
  const headers = { ...json, Cookie: cookie, 'X-CSRF-Token': csrf! }
  const webPatch = (path: string, payload: object) => api(path, { method: 'PATCH', headers, body: JSON.stringify(payload) })
  expect((await webPatch('preferences', { palette: 'green', theme: 'dark' })).ok).toBe(true)
  const { session } = await createRemoteAuthClient().login({ ...credentials, provider: 'self-hosted', server: origin! }, randomUUID())
  expect(session.preferenceSync).toBe(true)
  const prefs = createDesktopPreferenceSync(fetch, vi.fn(), async () => ({
    locale: 'ja-JP', palette: 'cafe', calendarDoneMode: 'deadline',
  }))
  const events = createDesktopSyncEvents(fetch, vi.fn(), vi.fn(), undefined, prefs.refresh)
  const liveAbort = new AbortController()
  try {
    prefs.setSession(session)
    events.start(session)
    await vi.waitFor(() => expect(prefs.overlay()).toMatchObject({ locale: 'ja-JP', palette: 'green', calendarDoneMode: 'deadline' }))
    expect(prefs.overlay()).not.toHaveProperty('theme')
    expect((await webPatch('preferences?sync=1&initialize=1', { palette: 'neutral' })).status).toBe(403)
    expect((await webPatch('preferences', { palette: 'blue', calendarWeekStart: 'sunday' })).ok).toBe(true)
    expect((await webPatch('users/me', { timezone: 'Asia/Tokyo' })).ok).toBe(true)
    await vi.waitFor(() => expect(prefs.overlay()).toMatchObject({ palette: 'blue', calendarWeekStart: 'sunday', timezone: 'Asia/Tokyo' }))
    const live = await api('live/stream', { headers, signal: AbortSignal.any([liveAbort.signal, AbortSignal.timeout(5000)]) })
    expect(live.ok).toBe(true)
    const reader = live.body!.getReader()
    await reader.read()
    expect(await prefs.save({ calendarDoneMode: 'done', timezone: 'Asia/Shanghai', theme: 'system' })).toEqual({ theme: 'system' })
    let frames = ''
    const decoder = new TextDecoder()
    const changed = /event: preferences|"resource":"preferences"/
    while (!changed.test(frames)) {
      const item = await reader.read()
      if (item.done) break
      frames += decoder.decode(item.value, { stream: true })
    }
    expect(frames).toMatch(changed)
    await reader.cancel()
    expect(await (await api('preferences', { headers })).json()).toMatchObject({
      calendarDoneMode: 'done', timezone: 'Asia/Shanghai', theme: 'dark',
    })
    expect((await api('preferences?sync=1')).status).toBe(401)
  } finally {
    liveAbort.abort()
    events.stop()
    prefs.setSession(null)
  }
}, 20_000)
