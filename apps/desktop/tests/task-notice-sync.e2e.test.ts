import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { expect, it, vi } from 'vitest'
import { createTaskNoticeSync } from '../src/main/auth/task-notice-sync.js'
import { CoreHost } from '../src/main/core-host.js'
import { createDesktopSyncEvents } from '../src/main/auth/sync-events.js'

const origin = process.env.GUGU_NOTIFICATIONS_TEST_ORIGIN
const isolated = origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin) &&
  process.env.DATABASE_URL?.includes('host=%2Ftmp%2Fgugu-sync-e2e-')

it.skipIf(!isolated)('任务通知在授权后入队，重启补传并双向同步已读状态', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-task-notice-'))
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const open = () => CoreHost.launch(process.execPath, entry, join(root, 'core.db'))
  let host = await open()
  async function user() {
    const username = 'task_notice_' + randomUUID().slice(0, 8)
    const password = randomUUID()
    const headers = { 'Content-Type': 'application/json' }
    const register = await fetch(origin + '/api/v1/auth/register', { method: 'POST', headers,
      body: JSON.stringify({ username, password, email: username + '@example.test' }) })
    expect(register.status).toBe(201)
    const { session } = await createRemoteAuthClient().login({ username, password, provider: 'official-saas', server: origin! }, randomUUID())
    const web = await fetch(origin + '/api/v1/auth/login', {
      method: 'POST', headers, body: JSON.stringify({ username, password }),
    })
    return { session, token: (await web.json()).access_token as string }
  }
  const makeReminder = async (name: string) => {
    await host.request('schedules.create', { fields: { name, payload: '合成提醒正文', schedule_kind: 'once',
      start_at: new Date(Date.now() + 650).toISOString(), channels: ['web'] } })
    await vi.waitFor(async () => {
      const claimed = await host.request<Array<{ name: string }>>('schedules.claim')
      expect(claimed.some(task => task.name === name)).toBe(true)
    }, { timeout: 4_000, interval: 100 })
  }
  const api = async (token: string, path = '', data?: unknown) => fetch(origin + '/api/v1/notifications' + path, {
    method: data ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  const list = async (token: string) => (await api(token)).json()
  const sse = vi.fn()
  const changed = vi.fn()
  const events = createDesktopSyncEvents(fetch, vi.fn(), sse, changed)
  try {
    const a = await user()
    const b = await user()
    let sync = createTaskNoticeSync(host, fetch, vi.fn())
    expect(await sync.enabled(a.session)).toBe(false)
    await makeReminder('授权前提醒')
    await sync.push(a.session)
    expect(await list(a.token)).toEqual([])
    expect(await sync.configure(a.session, true)).toBe(true)
    await makeReminder('待补传提醒')

    const offline = createTaskNoticeSync(host, async () => { throw new Error('offline') }, vi.fn())
    await expect(offline.push(a.session)).rejects.toThrow('offline')
    await host.close()
    host = await open()
    expect(await list(a.token)).toEqual([])
    events.start(a.session)
    await vi.waitFor(() => expect(sse).toHaveBeenLastCalledWith(true))
    changed.mockClear()

    // SaaS 已入库但回执丢失，客户端在恢复后应安全重传。
    const lostReceipt = createTaskNoticeSync(host, async (...args) => {
      const response = await fetch(...args)
      expect(response.status).toBe(200)
      await response.body?.cancel()
      throw new Error('receipt lost')
    }, vi.fn())
    await expect(lostReceipt.push(a.session)).rejects.toThrow('receipt lost')
    await vi.waitFor(() => expect(changed).toHaveBeenCalled())
    sync = createTaskNoticeSync(host, fetch, vi.fn())
    await sync.push(a.session)
    const inbox = await list(a.token)
    expect(inbox).toMatchObject([{ title: '待补传提醒', content: '合成提醒正文', source: 'scheduled_task', unread: true }])
    expect(inbox).toHaveLength(1)
    expect(await list(b.token)).toEqual([])
    expect((await api(a.token, '/desktop-tasks', {})).status).toBe(403)
    expect((await api(a.token, '/read', { ids: [inbox[0].id] })).status).toBe(200)
    const local = await host.request('notifications.list')
    expect(local).toEqual(expect.arrayContaining([expect.objectContaining({ title: '待补传提醒', unread: true })]))
    await sync.push(a.session)
    expect(await host.request('notifications.list')).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '待补传提醒', unread: false }),
    ]))

    await makeReminder('关闭时待发送')
    await sync.configure(a.session, false)
    await makeReminder('关闭后提醒')
    await sync.configure(a.session, true)
    await makeReminder('切换账号前提醒')
    await sync.rebind(b.session)
    await sync.configure(b.session, true)
    await sync.push(b.session)
    await sync.push(a.session)
    expect(await list(b.token)).toEqual([])
    expect(await list(a.token)).toHaveLength(1)

    // 模拟本机已产生的长通知，覆盖 SQLite 入队、分帧和云端原文读取。
    const fullContent = '中🌟"\n'.repeat(40_000) + '正文结尾'
    await host.close()
    const database = new DatabaseSync(join(root, 'core.db'))
    database.exec('PRAGMA busy_timeout=5000')
    let localId: number
    try {
      localId = Number(database.prepare(`INSERT INTO site_notifications(title,content,color,target,bubble,persist,created_by,created_at)
        SELECT ?,?,'#7b7fb2',owner,0,1,'scheduled_task',? FROM desktop_task_notice_consent`)
        .run('长任务通知', fullContent, new Date().toISOString()).lastInsertRowid)
    } finally {
      database.close()
    }
    host = await open()
    sync = createTaskNoticeSync(host, fetch, vi.fn())
    await host.request('notifications.read', { ids: [localId] })
    await sync.push(b.session)
    const [longNotice] = await list(b.token)
    expect(longNotice?.title).toBe('长任务通知')
    expect(longNotice?.content === fullContent).toBe(true)
    expect(longNotice?.unread).toBe(false)
    expect(await list(a.token)).toHaveLength(1)
  } finally {
    events.stop()
    await host.close()
    await rm(root, { recursive: true, force: true })
  }
}, 35_000)
