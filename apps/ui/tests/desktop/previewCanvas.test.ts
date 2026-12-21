// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { desktopData } from '@desktop/bridge/bridge'

it('桌面浏览器预览从 Core 保存并读取画布及其内容和连线', async () => {
  const previousUrl = window.location.href
  window.history.replaceState(null, '', '/desktop.html?desktopPreview=1')
  const canvas = { id: 7, title: '合成画布', projectId: null, data: {} }
  const results = { createCanvas: canvas, canvases: [canvas], canvasItems: [], canvasRelations: [] }
  const calls: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe('/__desktop-preview/mind')
    const body = JSON.parse(String(init.body))
    calls.push(body)
    return new Response(JSON.stringify({ ok: true, result: results[body.method as keyof typeof results] }), {
      headers: { 'Content-Type': 'application/json' },
    })
  })

  try {
    expect(await desktopData.createCanvas(canvas.title)).toEqual(canvas)
    expect(await desktopData.canvases()).toEqual([canvas])
    expect(await desktopData.canvasItems(canvas.id)).toEqual([])
    expect(await desktopData.canvasRelations(canvas.id)).toEqual([])
    expect(calls).toEqual([
      { method: 'createCanvas', args: [canvas.title] },
      { method: 'canvases', args: [] },
      { method: 'canvasItems', args: [canvas.id] },
      { method: 'canvasRelations', args: [canvas.id] },
    ])
  } finally {
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', previousUrl)
  }
})

it('预览复用工作区连接，笔记事件单独通知，页面卸载后停止接收', async () => {
  const previousUrl = window.location.href
  window.history.replaceState(null, '', '/desktop.html?desktopPreview=1')
  const projects = vi.fn()
  const mind = vi.fn()
  const stream = new TransformStream<Uint8Array, Uint8Array>()
  const writer = stream.writable.getWriter()
  const emit = (type: string) => writer.write(new TextEncoder().encode(`data: ${JSON.stringify({ type })}\n\n`))
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    new Response(stream.readable, { headers: { 'Content-Type': 'text/event-stream' } }))
  vi.stubGlobal('fetch', fetch)
  const stop = desktopData.onWorkspaceChanged(projects, mind)
  try {
    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('/__desktop-preview/agent-sessions')
    expect(JSON.parse(String(init.body))).toEqual({ method: 'agentSessions', args: [{ action: 'watchProjects' }] })
    await emit('ready')
    await emit('mind_changed')
    await vi.waitFor(() => expect(mind).toHaveBeenCalledOnce())
    expect(projects).toHaveBeenCalledOnce()
    await emit('projects_changed')
    await vi.waitFor(() => expect(projects).toHaveBeenCalledTimes(2))
    expect(mind).toHaveBeenCalledOnce()
    stop?.()
    expect(init.signal?.aborted).toBe(true)
    await emit('mind_changed')
    await writer.closed.catch(() => {})
    expect(mind).toHaveBeenCalledOnce()
  } finally {
    stop?.()
    await writer.close().catch(() => {})
    vi.unstubAllGlobals()
    window.history.replaceState(null, '', previousUrl)
  }
})

it('桌面原生工作区继续使用两条 IPC 通知并一起解除订阅', () => {
  const projects = vi.fn()
  const mind = vi.fn()
  const stopProjects = vi.fn()
  const stopMind = vi.fn()
  const native = {
    onProjectsChanged: vi.fn(() => stopProjects),
    onMindChanged: vi.fn(() => stopMind),
  }
  vi.stubGlobal('guguDesktop', native)
  try {
    const stop = desktopData.onWorkspaceChanged(projects, mind)
    expect(native.onProjectsChanged).toHaveBeenCalledWith(projects)
    expect(native.onMindChanged).toHaveBeenCalledWith(mind)
    stop?.()
    expect(stopProjects).toHaveBeenCalledOnce()
    expect(stopMind).toHaveBeenCalledOnce()
  } finally {
    vi.unstubAllGlobals()
  }
})
