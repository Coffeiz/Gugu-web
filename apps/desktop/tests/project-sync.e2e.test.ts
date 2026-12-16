import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CoreHost } from '../src/main/core-host.js'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { expect, it, vi } from 'vitest'
import { createDesktopProjectSync, createProjectSyncSchedule } from '../src/main/auth/project-sync.js'

const origin = process.env.GUGU_PROJECT_SYNC_TEST_ORIGIN
type Project = { id: number; name: string; version: number; deletedAt: string | null; progress: number }
type Revision = { sync_id: string; version: number; operation: string; operated_at?: string; deleted_at?: string; deleted_data?: { name: string }; status?: string; data: { name: string } | null }

it.skipIf(!origin)('通过真实 HTTP 同步桌面项目，保留离线提交与并发编辑', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-project-sync-'))
  const database = join(root, 'project.db')
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const open = () => CoreHost.launch(process.execPath, entry, database)
  let desktop = await open()
  try {
    const credentials = { username: 'sync_' + randomUUID().slice(0, 8), password: randomUUID() }
    const register = (input: typeof credentials) => fetch(origin + '/api/v1/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, email: input.username + '@example.test' }),
    })
    expect((await register(credentials)).status).toBe(201)
    const web = await fetch(origin + '/api/v1/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'cookie' },
      body: JSON.stringify(credentials),
    })
    expect(web.status).toBe(200)
    const cookie = web.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ')
    const csrf = /(?:^|; )gugu_saas_csrf=([^;]+)/u.exec(cookie)?.[1]
    expect(csrf).toBeTruthy()
    const auth = createRemoteAuthClient()
    const login = { ...credentials, server: origin! }
    const { session } = await auth.login(login, randomUUID())
    const cloud = async <T>(path: string, body?: unknown): Promise<T> => {
      const reply = await fetch(origin + '/api/v1/sync/projects/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf! },
        body: body ? JSON.stringify(body) : undefined,
      })
      expect(reply.status).toBe(200)
      return await reply.json() as T
    }
    const push = async (sync_id: string, base_version: number, name?: string, restore?: true, operated_at?: string) => {
      const { results: [result] } = await cloud<{ results: Revision[] }>('push', {
        mutations: [{ mutation_id: randomUUID(), sync_id, base_version, operated_at,
          operation: name ? 'upsert' : 'delete', ...(name ? { data: { name } } : {}), ...(restore ? { restore } : {}) }],
      })
      expect(result?.status).toBe('applied')
    }
    const changes = async () => (await cloud<{ changes: Revision[] }>('pull')).changes
    const create = (name: string) => desktop.request<Project>('projects.board.create', { fields: { name } }, randomUUID())
    const list = async (collection = 'active') => (await desktop.request<{ items: Project[] }>('projects.board.list', { collection, offset: 0 })).items
    const update = (row: Project, name: string) => desktop.request('projects.board.update', {
      id: row.id, version: row.version, fields: { name },
    })
    const find = async (name: string) => {
      const row = (await list()).find(item => item.name === name)
      expect(row).toBeDefined()
      return row!
    }
    let loseReceipt = false
    let beforePush: (() => Promise<void>) | undefined
    const network: typeof fetch = async (url, init) => {
      const pushRequest = new URL(String(url)).pathname.endsWith('/push')
      if (pushRequest && beforePush) {
        const run = beforePush
        beforePush = undefined
        await run()
      }
      const response = await fetch(url, init)
      if (pushRequest && loseReceipt) {
        expect(response.status).toBe(200)
        await response.body?.cancel()
        throw new Error('合成网络中断')
      }
      return response
    }
    const synchronize = createDesktopProjectSync({
      request: <T>(method: string, params: Record<string, unknown>) => desktop.request<T>(method, params),
    }, network)
    const seedId = randomUUID()
    await push(seedId, 0, '云端初始项目')
    await create('本地已有项目')
    await create('另一个已有项目')
    const localTrash = await create('同步前已删除的项目')
    await desktop.request('projects.board.delete', { id: localTrash.id })
    const localDeletedAt = (await list('deleted')).find(row => row.id === localTrash.id)!.deletedAt!
    expect(await synchronize(session)).toEqual({ bound: false, blocked: false })
    expect((await list()).map(row => row.name)).not.toContain('云端初始项目')

    await desktop.request('projects.sync.desktop', { action: 'bind', account: JSON.stringify([session.origin, session.accountId]) })
    expect(await synchronize(session)).toMatchObject({ initialized: true, automatic: false })
    const imported = await find('云端初始项目')
    expect((await changes()).map(row => row.data?.name)).toEqual(['云端初始项目'])
    expect(await synchronize(session, { action: 'enable-auto' })).toMatchObject({ automatic: true })
    const initialHistory = await changes()
    expect(initialHistory.filter(row => row.operation === 'upsert').map(row => row.data?.name))
      .toEqual(['云端初始项目', '本地已有项目', '另一个已有项目'])
    const trash = initialHistory.find(row => row.operation === 'delete')!
    expect(trash).toMatchObject({
      version: 1, data: null, deleted_data: { name: '同步前已删除的项目' },
    })
    expect(Date.parse(trash.deleted_at!)).toBe(Date.parse(localDeletedAt))

    const replica = await CoreHost.launch(process.execPath, entry, join(root, 'replica.db'))
    try {
      const replicaSync = createDesktopProjectSync(replica, fetch)
      await replicaSync(session, { action: 'enable-auto' })
      const deleted = await replica.request<{ items: Project[] }>('projects.board.list', { collection: 'deleted', offset: 0 })
      expect(deleted.items).toEqual([expect.objectContaining({ name: '同步前已删除的项目' })])
      expect(Date.parse(deleted.items[0]!.deletedAt!)).toBe(Date.parse(localDeletedAt))
      await push(trash.sync_id, 1, '从网页恢复的项目', true)
      await replicaSync(session)
      const restored = await replica.request<{ items: Project[] }>('projects.board.list', { collection: 'active', offset: 0 })
      expect(restored.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: deleted.items[0]!.id, name: '从网页恢复的项目' })]))
    } finally {
      await replica.close()
    }
    await synchronize(session)
    expect((await find('从网页恢复的项目')).id).toBe(localTrash.id)

    await push(seedId, 1, '网页修改')
    await synchronize(session)
    const edited = await find('网页修改')
    expect(edited.id).toBe(imported.id)

    await update(edited, '桌面离线修改')
    await desktop.close()
    desktop = await open()
    loseReceipt = true
    expect(await synchronize(session)).toMatchObject({ unavailable: true })
    expect((await changes()).filter(row => row.sync_id === seedId).map(row => row.version)).toEqual([1, 2, 3])
    await desktop.close()
    desktop = await open()
    loseReceipt = false
    expect(await synchronize(session)).not.toHaveProperty('unavailable')
    expect((await changes()).filter(row => row.sync_id === seedId).map(row => row.version)).toEqual([1, 2, 3])

    await update(await find('桌面离线修改'), '桌面并发修改')
    // 将网页写入安排在桌面准备好旧基准版本之后、请求到达 SaaS 之前。
    beforePush = () => push(seedId, 3, '网页并发修改')
    expect(await synchronize(session)).toMatchObject({ conflicts: [] })
    expect((await find('网页并发修改')).id).toBe(imported.id)
    expect((await changes()).filter(row => row.sync_id === seedId).map(row => row.version)).toEqual([1, 2, 3, 4])

    await desktop.request('projects.board.delete', { id: imported.id })
    await synchronize(session)
    expect((await changes()).at(-1)).toMatchObject({ sync_id: seedId, operation: 'delete', version: 5, deleted_at: expect.any(String), deleted_data: { name: '网页并发修改' } })
    await push(seedId, 5, '网页恢复项目', true)
    await synchronize(session)
    expect((await find('网页恢复项目')).id).toBe(imported.id)
    await delay(15)
    const earlierCloudOperation = new Date().toISOString()
    await delay(20)
    await update(await find('网页恢复项目'), '较新的桌面操作')
    // 较早的网页操作先到服务器，但较新的桌面操作以过时基准到达时仍胜出。
    beforePush = () => push(seedId, 6, '较早的网页操作', undefined, earlierCloudOperation)
    expect(await synchronize(session)).toMatchObject({ conflicts: [] })
    expect((await find('较新的桌面操作')).id).toBe(imported.id)
    const newest = (await changes()).at(-1)!
    expect(newest).toMatchObject({ version: 8, data: { name: '较新的桌面操作' } })
    // 同时间戳且基准落后的变更不得重写已确认版本。
    expect(await cloud('push', { mutations: [{
      mutation_id: randomUUID(), sync_id: seedId, base_version: 7,
      operated_at: newest.operated_at, operation: 'upsert', data: { name: '同时间戳的并发操作' },
    }] })).toMatchObject({ results: [{ status: 'conflict', current: { version: 8, data: { name: '较新的桌面操作' } } }] })

    await update(await find('较新的桌面操作'), '删除前的本地修改')
    beforePush = () => push(seedId, 8)
    await synchronize(session)
    expect(await list('deleted')).toEqual(expect.arrayContaining([expect.objectContaining({ id: imported.id })]))
    expect((await list()).some(row => row.name.includes('本地冲突副本'))).toBe(false)

    // 发送期间再写本机，第一条回执只能推进已确认基线。
    const uploaded = await find('本地已有项目')
    await update(uploaded, '等待云端回执')
    beforePush = async () => { await update(await find('等待云端回执'), '发送期间又修改') }
    await synchronize(session)
    const history = await changes()
    const uploadedId = history.find(row => row.data?.name === '本地已有项目')!.sync_id
    const selectedHistory = history.filter(row => row.sync_id === uploadedId)
    expect(selectedHistory.map(row => row.data?.name)).toEqual(['本地已有项目', '等待云端回执', '发送期间又修改'])

    // SQLite 可能复用最大的已清理 ID，复用后新项目使用不同的同步标识。
    const disposable = await create('允许清理')
    await synchronize(session)
    const disposedSyncId = (await changes()).at(-1)!.sync_id
    await desktop.request('projects.board.delete', { id: disposable.id })
    await desktop.request('projects.board.purge', { id: disposable.id })
    const reused = await create('复用 ID 的本地项目')
    expect(reused.id).toBe(disposable.id)
    await synchronize(session)
    const finalHistory = await changes()
    expect(finalHistory.filter(row => row.sync_id === disposedSyncId).at(-1)).toMatchObject({ operation: 'delete' })
    expect(finalHistory.find(row => row.data?.name === reused.name)?.sync_id).toEqual(expect.any(String))
    expect(finalHistory.find(row => row.data?.name === reused.name)?.sync_id).not.toBe(disposedSyncId)
    expect(finalHistory.some(row => row.data?.name.includes('本地冲突副本'))).toBe(false)

    const second = { ...credentials, username: credentials.username + '_other' }
    expect((await register(second)).status).toBe(201)
    const other = await auth.login({ ...login, ...second }, randomUUID())
    expect(await synchronize(other.session)).toEqual({ bound: false, blocked: true })
    const empty = await fetch(origin + '/api/v1/sync/projects/pull', {
      headers: { Authorization: 'Bearer ' + other.session.token },
    })
    expect(await empty.json()).toMatchObject({ changes: [] })
    await desktop.close()
    desktop = await CoreHost.launch(process.execPath, entry, join(root, 'fresh.db'))
    await create('首次绑定前已有项目')
    expect(await synchronize(other.session, { action: 'enable-all' }))
      .toMatchObject({ initialized: true, automatic: true, workspace: { bound: true, initialized: true } })
    const otherChanges = async () => {
      const response = await fetch(origin + '/api/v1/sync/projects/pull', {
        headers: { Authorization: 'Bearer ' + other.session.token },
      })
      expect(response.status).toBe(200)
      return await response.json() as { changes: Revision[] }
    }
    expect(await otherChanges()).toMatchObject({
      changes: [{ operation: 'upsert', data: { name: '首次绑定前已有项目' } }],
    })
    const schedule = createProjectSyncSchedule()
    desktop.onProjectWrite = schedule.wake
    const scheduledSync = vi.fn((work: Parameters<typeof synchronize.background>[1]) => synchronize.background(other.session, work))
    schedule.register(scheduledSync)
    try {
      await vi.waitFor(() => expect(scheduledSync).toHaveBeenCalledTimes(1))
      await scheduledSync.mock.results[0]?.value
      const row = await find('首次绑定前已有项目')
      await desktop.request('projects.board.update', {
        id: row.id, version: row.version, fields: { status: 'done', progress: 100 },
      })
      await vi.waitFor(async () => {
        expect((await otherChanges()).changes.at(-1)).toMatchObject({ data: { status: 'done', progress: 100 } })
      }, { timeout: 3_000 })
      const localDone = await desktop.request<Project & { doneAt: string }>('projects.board.get', { id: row.id })
      const lastSnapshot = (await otherChanges()).changes.at(-1)!
      expect(lastSnapshot.data).toMatchObject({ done_at: new Date(localDone.doneAt).toISOString() })
      const completed = (await otherChanges()).changes.at(-1)!
      const cloudEdit = await fetch(origin + '/api/v1/sync/projects/push', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + other.session.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mutations: [{
          mutation_id: randomUUID(), sync_id: completed.sync_id, base_version: completed.version,
          operation: 'upsert', data: { name: '云端后台修改', status: 'active', progress: 50 },
        }] }),
      })
      expect(await cloudEdit.json()).toMatchObject({ results: [{ status: 'applied' }] })
      await vi.waitFor(async () => {
        expect(await list()).toEqual(expect.arrayContaining([expect.objectContaining({ id: row.id, name: '云端后台修改', progress: 50 })]))
      }, { timeout: 8_000, interval: 150 })
      const remembered = await fetch(origin + '/api/v1/sync/projects/push', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + other.session.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mutations: [{
          mutation_id: randomUUID(), sync_id: randomUUID(), base_version: 0, operation: 'upsert',
          data: { name: '历史完成日期', status: 'done', start_date: '2026-11-23', deadline: '2026-12-25',
            done_at: '2026-11-23T10:46:15.665Z' },
        }] }),
      })
      expect(await remembered.json()).toMatchObject({ results: [{ status: 'applied' }] })
      schedule.stop()
      await synchronize(other.session)
      const historic = await find('历史完成日期')
      const historicDetails = await desktop.request<{ doneAt: string }>('projects.board.get', { id: historic.id })
      expect(new Date(historicDetails.doneAt).toISOString()).toBe('2026-11-23T10:46:15.665Z')
    } finally {
      schedule.stop()
    }
  } finally {
    await desktop.close()
    await rm(root, { recursive: true, force: true })
  }
}, 90_000)

const webOrigin = process.env.GUGU_WEBHOST_SYNC_TEST_ORIGIN
it.skipIf(!webOrigin)('WebHost 自动同步无联系人的新项目，回执丢失重试只创建一次', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-web-sync-'))
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const desktop = await CoreHost.launch(process.execPath, entry, join(root, 'project.db'))
  try {
    const username = 'sync_' + randomUUID().slice(0, 8)
    const password = randomUUID()
    const registration = await fetch(webOrigin + '/api/v1/auth/register', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password, email: username + '@example.test' }),
    })
    expect(registration.status).toBe(201)
    const { session } = await createRemoteAuthClient().login({ server: webOrigin!, username, password }, randomUUID())
    let attempts = 0
    const sync = createDesktopProjectSync({ request: (method, params) => desktop.request(method, params) },
      async (url, init) => {
        const response = await fetch(url, init)
        if (String(url).endsWith('/projects/push') && response.ok && ++attempts === 1) {
          await response.body?.cancel()
          throw new Error('模拟回执丢失')
        }
        return response
      })
    expect(await sync(session, { action: 'enable-auto' })).toMatchObject({ automatic: true })
    await desktop.request('projects.board.create', { fields: { name: '新项目' } }, randomUUID())
    await expect(sync.background(session, new Set(['push-projects']))).rejects.toThrow()
    await sync.background(session, new Set(['push-projects']))
    expect(attempts).toBe(2)
    const response = await fetch(webOrigin + '/api/v1/sync/projects/pull', {
      headers: { Authorization: 'Bearer ' + session.token },
    })
    expect(response.status).toBe(200)
    expect((await response.json()).changes).toMatchObject([{ version: 1, data: { name: '新项目' } }])
  } finally {
    await desktop.close()
    await rm(root, { recursive: true, force: true })
  }
}, 30_000)
