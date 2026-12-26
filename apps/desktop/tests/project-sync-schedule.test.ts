import { expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopSyncEvents } from '../src/main/modules/auth/sync-events.js'
import { createDesktopProjectSync, createProjectSyncSchedule } from '../src/main/modules/auth/project-sync.js'

it('合并连续项目写入，同步期间的新写入触发下一轮，空闲时定期读取云端', async () => {
  vi.useFakeTimers()
  const schedule = createProjectSyncSchedule()
  try {
    let finish: () => void = () => {}
    const sync = vi.fn<() => Promise<unknown>>()
      .mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
      .mockResolvedValue(undefined)
    schedule.register(sync)
    schedule.wake()
    expect(sync).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(sync).toHaveBeenCalledTimes(1)
    schedule.wake('push-projects')
    schedule.wake('pull-workspace')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sync).toHaveBeenCalledTimes(1)
    finish()
    await vi.advanceTimersByTimeAsync(301)
    expect(sync).toHaveBeenCalledTimes(2)
    expect(sync).toHaveBeenLastCalledWith(new Set(['push-projects', 'pull-workspace']))
    await vi.advanceTimersByTimeAsync(4_000)
    expect(sync).toHaveBeenCalledTimes(3)
    schedule.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(sync).toHaveBeenCalledTimes(3)
  } finally {
    schedule.stop()
    vi.useRealTimers()
  }
})

it('空闲 SSE 保活不发请求，远端只拉对应资源，本地变更只上传', async () => {
  vi.useFakeTimers()
  const session: RemoteSession = {
    origin: 'https://sync.example.test', accountId: '12a1c380-4203-40a4-8da6-687caafe5595',
    token: 'a'.repeat(43), provider: 'managed', projectSync: true, workspaceSync: true,
  }
  const calls: string[] = []
  let feed!: ReadableStreamDefaultController<Uint8Array>
  const send = (text: string) => feed.enqueue(new TextEncoder().encode(text))
  let awaitingUpload = false
  const sync = createDesktopProjectSync({
    async request<T>(_method: string, params: Record<string, unknown>) {
      if (params.action === 'status') return { bound: true, initialized: true, cursor: '0' } as T
      if (params.action === 'prepare' && awaitingUpload) {
        awaitingUpload = false
        return { mutation_id: 'pending' } as T
      }
      return null as T
    },
  }, async (url, init) => {
    const path = new URL(String(url)).pathname
    calls.push(path)
    if (path === '/api/v1/sync/entitlement') return Response.json({ allowed: true })
    return Response.json(init?.method === 'POST'
      ? { results: [{ mutation_id: 'pending' }] }
      : { changes: [], next_cursor: '0', has_more: false })
  })
  const schedule = createProjectSyncSchedule()
  const events = createDesktopSyncEvents(async () => new Response(
    new ReadableStream({ start(controller) { feed = controller } }),
    { headers: { 'content-type': 'text/event-stream' } },
  ), schedule.wake, schedule.setEventsConnected, () => schedule.wake('notices'))
  try {
    schedule.register(work => sync.background(session, work))
    events.start(session)
    send('data: ready\n\n')
    await vi.advanceTimersByTimeAsync(350)
    expect(calls.splice(0)).toEqual(['/api/v1/sync/entitlement', '/api/v1/sync/projects/pull', '/api/v1/sync/workspace/pull'])
    send(': keepalive\n\nevent: notifications\ndata: refresh\n\n')
    await vi.advanceTimersByTimeAsync(5_000)
    expect(calls).toEqual([])
    send('data: workspace\n\n')
    await vi.advanceTimersByTimeAsync(350)
    expect(calls.splice(0)).toEqual(['/api/v1/sync/workspace/pull'])
    awaitingUpload = true
    schedule.wake('push-projects')
    await vi.advanceTimersByTimeAsync(350)
    expect(calls.splice(0)).toEqual(['/api/v1/sync/projects/push'])
    feed.close()
    await vi.advanceTimersByTimeAsync(1_100)
    send('data: ready\n\n')
    await vi.advanceTimersByTimeAsync(350)
    expect(calls).toEqual(['/api/v1/sync/entitlement', '/api/v1/sync/projects/pull', '/api/v1/sync/workspace/pull'])
  } finally {
    events.stop()
    schedule.stop()
    vi.useRealTimers()
  }
})
