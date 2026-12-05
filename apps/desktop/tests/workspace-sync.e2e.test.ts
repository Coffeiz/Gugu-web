import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { createRemoteAuthClient } from '@gugu/auth/client'
import { expect, it } from 'vitest'
import { createDesktopProjectSync } from '../src/main/auth/project-sync.js'
import { CoreHost } from '../src/main/core-host.js'

const origin = process.env.GUGU_PROJECT_SYNC_TEST_ORIGIN
type Card = { id: number; nodeId: number; x: number; y: number; node: { title: string; contentMd: string; refId?: number } }
type Edge = { id: number; srcNodeId: number; dstNodeId: number }
type Canvas = { id: number; title: string; data: { x?: number; scale?: number; relationAnchors?: Record<string, unknown> } }
type Entry = { id: number; title: string; version: number; contentMd?: string; description?: string }

it.skipIf(!origin)('日历、笔记和画布共用同步游标、离线队列与并发规则', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-workspace-sync-'))
  const entry = fileURLToPath(new URL('../../../packages/core/dist/runtime/transport/stdio.js', import.meta.url))
  const open = () => CoreHost.launch(process.execPath, entry, join(root, 'desktop.db'))
  let desktop = await open()
  try {
    const auth = createRemoteAuthClient()
    async function account() {
      const username = 'workspace_' + randomUUID().slice(0, 8)
      const password = randomUUID()
      const response = await fetch(origin + '/api/v1/auth/register', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, email: username + '@example.test' }),
      })
      expect(response.status).toBe(201)
      return (await auth.login({ username, password, server: origin!, provider: 'official-saas' }, randomUUID())).session
    }
    const session = await account()
    const other = await account()
    async function api<T = Entry>(path: string, method: string, body?: unknown, code = 200, token = session.token): Promise<T> {
      const response = await fetch(origin + '/api/v1/' + path, {
        method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      expect(response.status).toBe(code)
      return (code === 204 ? undefined : await response.json()) as T
    }
    const notes = () => desktop.request<{ items: Entry[] } | Entry[]>('mind.notes.list')
      .then(result => Array.isArray(result) ? result : result.items)
    const calendar = () => desktop.request<Entry[]>('calendar.list')
    let loseReceipt = false
    const network: typeof fetch = async (url, init) => {
      const response = await fetch(url, init)
      if (loseReceipt && new URL(String(url)).pathname === '/api/v1/sync/workspace/push') {
        expect(response.status).toBe(200)
        await response.body?.cancel()
        throw new Error('合成网络中断')
      }
      return response
    }
    const sync = createDesktopProjectSync({ request: (method, params) => desktop.request(method, params) }, network)

    const project = await api<{ results: { project_id: number }[] }>('sync/projects/push', 'POST', {
      mutations: [{
        sync_id: randomUUID(), mutation_id: randomUUID(), base_version: 0, operation: 'upsert', data: { name: '活动关联项目' },
      }],
    })
    const cloudEvent = await api('events', 'POST', {
      title: '网页活动', date: '2026-12-04', type: 'event', project_id: project.results[0]!.project_id,
    }, 201)
    const cloudNote = await api('mind/notes', 'POST', { title: '网页笔记', contentMd: '网页正文' }, 201)
    const desktopNoteBody = '长笔记正文'.repeat(12_000)
    const localNote = await desktop.request<Entry>('mind.notes.create', { title: '桌面笔记', contentMd: desktopNoteBody })
    await desktop.request<Entry>('calendar.create', { title: '桌面活动', date: '2026-12-04' })

    const localCanvas = await desktop.request<Canvas>('mind.canvases.create', { title: '桌面画布' })
    await desktop.request('mind.canvases.notes.create', { canvasId: localCanvas.id, body: { title: '桌面画布卡片', contentMd: '桌面布局', x: 20, y: 30 } })
    const cloudCanvas = await api<Canvas>('mind/canvases', 'POST', { title: '网页画布' }, 201)
    const firstCard = await api<Card>('mind/canvases/' + cloudCanvas.id + '/notes', 'POST',
      { title: '第一张卡片', contentMd: '第一段正文', x: 120, y: 180 }, 201)
    const secondCard = await api<Card>('mind/canvases/' + cloudCanvas.id + '/notes', 'POST',
      { title: '第二张卡片', contentMd: '第二段正文', x: 420, y: 200 }, 201)
    const cloudEdge = await api<Edge>('mind/relations', 'POST',
      { canvasId: cloudCanvas.id, srcNodeId: firstCard.nodeId, dstNodeId: secondCard.nodeId }, 201)
    const projectNode = await api<{ id: number }>('mind/nodes/ref', 'POST', {
      refType: 'project', refId: project.results[0]!.project_id,
    }, 201)
    await api('mind/canvases/' + cloudCanvas.id + '/items', 'POST', { nodeId: projectNode.id, x: 240, y: 450 }, 201)
    await api('mind/canvases/' + cloudCanvas.id, 'PATCH', { data: {
      x: 30, y: 45, scale: 0.8, relationAnchors: { [cloudEdge.id]: { srcSide: 'top', dstSide: 'bottom' } },
    } })
    const canvases = () => desktop.request<Canvas[]>('mind.canvases.list')
    const cards = (canvasId: number) => desktop.request<Card[]>('mind.canvases.items.list', { canvasId })
    const relations = (canvasId: number) => desktop.request<Edge[]>('mind.canvases.relations.list', { canvasId })

    await sync(session, { action: 'enable-auto' })
    expect(await sync(session)).toMatchObject({ workspace: { bound: false } })
    expect(await notes()).toEqual([expect.objectContaining({ id: localNote.id, title: '桌面笔记' })])
    expect(await sync(session, { action: 'enable-all' })).toMatchObject({ workspace: { initialized: true } })
    expect(await notes()).toEqual(expect.arrayContaining([expect.objectContaining({ title: '网页笔记', contentMd: '网页正文' })]))
    const syncedCanvas = (await canvases()).find(canvas => canvas.title === '网页画布')!
    expect(syncedCanvas.id).not.toBe(cloudCanvas.id)
    expect(syncedCanvas.data).toMatchObject({ x: 30, scale: 0.8 })
    const canvasCards = await cards(syncedCanvas.id)
    const localFirst = canvasCards.find(card => card.node.title === '第一张卡片')!
    const localSecond = canvasCards.find(card => card.node.title === '第二张卡片')!
    expect(localFirst).toMatchObject({ x: 120, y: 180, node: { contentMd: '第一段正文' } })
    const [localEdge] = await relations(syncedCanvas.id)
    expect([localEdge!.srcNodeId, localEdge!.dstNodeId].sort()).toEqual([localFirst.nodeId, localSecond.nodeId].sort())
    expect(syncedCanvas.data.relationAnchors?.[String(localEdge!.id)]).toBeDefined()
    const hostedCanvas = (await api<Canvas[]>('mind/canvases', 'GET')).find(canvas => canvas.title === '桌面画布')!
    expect(await api('mind/canvases/' + hostedCanvas.id + '/items', 'GET')).toEqual(
      expect.arrayContaining([expect.objectContaining({ node: expect.objectContaining({ title: '桌面画布卡片' }) })]))

    const projects = await desktop.request<{ items: Entry[] }>('projects.board.list', { collection: 'active', offset: 0 })
    expect(await calendar()).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: '网页活动', projectId: projects.items[0]!.id }),
    ]))

    expect(canvasCards).toEqual(expect.arrayContaining([expect.objectContaining({
      node: expect.objectContaining({ refId: projects.items[0]!.id }),
    })]))
    await desktop.request('mind.canvases.items.update', {
      canvasId: syncedCanvas.id, id: localFirst.id, body: { x: 333, y: 444 },
    })
    await sync(session)
    const moved = await api<Card[]>('mind/canvases/' + cloudCanvas.id + '/items', 'GET')
    expect(moved.find(card => card.node.title === '第一张卡片')).toMatchObject({ id: firstCard.id, x: 333, y: 444 })
    await desktop.request('mind.canvases.update', { id: syncedCanvas.id, body: { title: '较早的桌面画布标题' } })
    await delay(15)
    await api('mind/canvases/' + cloudCanvas.id, 'PATCH', { title: '较新的网页画布标题' })
    await sync(session)
    expect(await canvases()).toEqual(expect.arrayContaining([expect.objectContaining({
      id: syncedCanvas.id, title: '较新的网页画布标题',
    })]))
    await api('mind/canvases/' + cloudCanvas.id + '/relations/' + cloudEdge.id, 'DELETE', undefined, 204)
    await sync(session)
    expect(await relations(syncedCanvas.id)).toEqual([])
    await desktop.request('mind.canvases.delete', { id: syncedCanvas.id })
    await sync(session)
    expect((await api<Canvas[]>('mind/canvases', 'GET')).some(canvas => canvas.id === cloudCanvas.id)).toBe(false)

    const webNotes = await api<Entry[] | { items: Entry[] }>('mind/notes', 'GET')
    const noteList = Array.isArray(webNotes) ? webNotes : webNotes.items
    const uploadedNote = noteList.find(note => note.title === '桌面笔记')!
    expect((await api('mind/notes/' + uploadedNote.id, 'GET')).contentMd).toBe(desktopNoteBody)
    const webEvents = await api<Entry[] | { events: Entry[] }>('events?year=2026&month=12', 'GET')
    const eventList = Array.isArray(webEvents) ? webEvents : webEvents.events
    expect(eventList).toEqual(expect.arrayContaining([expect.objectContaining({ title: '桌面活动' })]))

    const edited = await api('events/' + cloudEvent.id, 'PATCH', { title: '网页活动修改', version: cloudEvent.version })
    await api('mind/notes/' + cloudNote.id, 'PATCH', { contentMd: '网页正文修改', version: cloudNote.version })
    await sync(session)
    expect(await notes()).toEqual(expect.arrayContaining([expect.objectContaining({ title: '网页笔记', contentMd: '网页正文修改' })]))
    const localCloudEvent = (await calendar()).find(event => event.title === '网页活动修改')!

    await desktop.request('mind.notes.update', { id: localNote.id, fields: { contentMd: '离线修改', version: localNote.version } })
    await desktop.close()
    desktop = await open()
    loseReceipt = true
    expect(await sync(session)).toMatchObject({ workspace: { unavailable: true } })
    loseReceipt = false
    expect(await sync(session)).toMatchObject({ workspace: { initialized: true } })
    const saved = await api('mind/notes/' + uploadedNote.id, 'GET')
    expect(saved).toMatchObject({ contentMd: '离线修改', version: uploadedNote.version + 1 })

    await desktop.request('calendar.update', { id: localCloudEvent.id, body: { title: '旧桌面修改', version: localCloudEvent.version } })
    await delay(10)
    const latest = await api('events/' + cloudEvent.id, 'PATCH', { title: '较新网页修改', version: edited.version })
    await sync(session)
    expect(await calendar()).toEqual(expect.arrayContaining([expect.objectContaining({ id: localCloudEvent.id, title: '较新网页修改' })]))

    const desktopNote = (await notes()).find(note => note.id === localNote.id)!
    await api('mind/notes/' + uploadedNote.id, 'PATCH', { contentMd: '先发生的网页改动', version: saved.version })
    await delay(15)
    await desktop.request('mind.notes.update', {
      id: localNote.id, fields: { contentMd: '后发生的桌面改动', version: desktopNote.version },
    })
    await sync(session)
    expect(await api('mind/notes/' + uploadedNote.id, 'GET')).toMatchObject({ contentMd: '后发生的桌面改动' })

    await api('events/' + cloudEvent.id + '?version=' + latest.version, 'DELETE', undefined, 204)
    await desktop.request('mind.notes.delete', { id: localNote.id })
    await sync(session)
    expect((await calendar()).some(event => event.id === localCloudEvent.id)).toBe(false)
    await api('mind/notes/' + uploadedNote.id, 'GET', undefined, 404)
    expect(await api('sync/workspace/pull', 'GET', undefined, 200, other.token)).toMatchObject({ changes: [] })
    expect(await sync(other)).toEqual({ bound: false, blocked: true })
  } finally {
    await desktop.close()
    await rm(root, { recursive: true, force: true })
  }
}, 90_000)
