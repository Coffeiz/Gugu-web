import { createPinia, setActivePinia } from 'pinia'
import { ref, watch } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n'
import { agentApi, CLIENT_ID, trackApi } from '@/services/api'
import { useChatStream } from '@/components/common/gugu-chat/run/useChatStream'
import { takeGeneratedImageMotion } from '@/components/common/gugu-chat/messages/generatedImageMotion'
import { mapSessionMessageDelta, mergeSessionMessageDelta } from '@/components/common/gugu-chat/sessions/sessionMessageSync'
import type { ChatMessage } from '@/components/common/gugu-chat/chatTypes'

vi.mock('@/services/sfx', () => ({ playGuguSfx: vi.fn() }))

function createOptions(messages: ChatMessage[], sessionId = ref<number | null>(42)) {
  let nextId = 100
  return {
    messages: ref(messages),
    mkid: () => nextId++,
    now: () => '12:00',
    inputText: ref(''),
    inputReferences: ref([]),
    sessionId,
    sessions: ref([]),
    getViewGeneration: () => 0,
    bindNewSessionId: (id: number) => { sessionId.value = id },
    pendingAtt: ref([]),
    composerRef: ref(null),
    setStatus: vi.fn(),
    clearStatus: vi.fn(),
    thinkingItem: () => ({ kind: 'dots' as const }),
    contextCompactingItem: () => ({ kind: 'dots' as const }),
    scrollBottom: vi.fn(async () => {}),
    fetchSessions: vi.fn(async () => {}),
    refreshAfterTools: vi.fn(async () => {}),
    playIncomingMessageSfx: vi.fn(),
  } as unknown as Parameters<typeof useChatStream>[0]
}


function item(eventId: string, kind: string, sequence: number, extra: Record<string, unknown> = {}) {
  return { eventId, kind, sequence, anchorMessageId: 42, timelineOrder: 42000000 + sequence,
    runId: 'run-a', roundId: 'r1', text: '', createdAt: '2026-01-01T01:02:00Z', updatedAt: '2026-01-01T01:02:00Z', ...extra }
}

function sseResponse(events: object[]) {
  return new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')))
      controller.close()
    },
  }))
}

describe('useChatStream 展示事件与生命周期', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.spyOn(agentApi, 'getMessages').mockRejectedValue(new Error('合成断网'))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })


  it('后台运行尚未订阅回复流时仍将消息写入当前会话队列', async () => {
    const options = createOptions([])
    options.sessions.value.push({ id: 42, isRunning: true } as typeof options.sessions.value[number])
    options.inputText.value = '排队消息'
    const patch = vi.fn(async () => {})
    options.queueAccess = {
      patch, replace: vi.fn(), release: vi.fn(),
      claim: vi.fn(async () => ({ claim_token: null })),
    }
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const stream = useChatStream(options)
    await stream.send()
    expect(patch).toHaveBeenCalledWith('session-42', 42, [expect.objectContaining({ text: '排队消息' })])
    expect(options.messages.value).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('等待用户选择时，普通输入留在队列，原回复结束后才发送', async () => {
    const options = createOptions([{ id: 1, role: 'interaction', text: '', time: '12:00', runId: 'question-run',
      interaction: { promptId: 2, toolCallId: 'ask', kind: 'question', title: '继续吗', body: '', options: [] } }])
    options.inputText.value = '下一条普通消息'
    const claim = vi.fn(async () => ({ claim_token: 'queued', text: '下一条普通消息' }))
    options.queueAccess = { patch: vi.fn(async () => {}), replace: vi.fn(), release: vi.fn(), claim }
    const send = vi.fn(async () => sseResponse([{ type: 'done' }]))
    const reply = new TransformStream<Uint8Array>()
    const resume = vi.fn(async () => new Response(reply.readable))
    options.httpStream = { send, resume }
    const stream = useChatStream(options)
    await stream.send()
    await stream.drainPendingQueue()
    expect(stream.pendingQueue.value).toHaveLength(1)
    expect(claim).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()

    options.messages.value[0]!.interaction!.resolved = true
    const writer = reply.writable.getWriter()
    const resumed = stream.resumeStream(42, 'question-run')
    try {
      await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce())
      await stream.drainPendingQueue()
      expect(send).not.toHaveBeenCalled()
      await writer.write(new TextEncoder().encode('data: {"type":"done","run_id":"question-run"}\n\n'))
    } finally {
      await writer.abort().catch(() => {})
      await resumed
    }
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('重试发送原消息一次并保留当前输入草稿', async () => {
    const options = createOptions([])
    options.inputText.value = '未发送的草稿'
    const request = vi.fn(async () => sseResponse([{ type: 'done' }]))
    vi.stubGlobal('fetch', request)
    await useChatStream(options).send({ retry: { id: 7, role: 'user', text: '原消息', time: '', runOutcome: { status: 'failed' } } })
    expect(options.messages.value[0]).toMatchObject({ role: 'user', text: '原消息' })
    expect(request).toHaveBeenCalledTimes(1)
    expect(options.inputText.value).toBe('未发送的草稿')
  })

  it('发送时在等待滚动和网络前同时显示用户气泡与准备状态', async () => {
    const options = createOptions([])
    options.inputText.value = '测试消息'
    const scroll = Promise.withResolvers<void>()
    vi.mocked(options.scrollBottom).mockReturnValueOnce(scroll.promise)
    const fetch = vi.fn(async () => sseResponse([{ type: 'done' }]))
    vi.stubGlobal('fetch', fetch)
    const sending = useChatStream(options).send()
    try {
      expect(options.messages.value[0]).toMatchObject({ role: 'user', text: '测试消息' })
      expect(options.setStatus).toHaveBeenCalledWith({ kind: 'text', label: i18n.global.t('chatUi.preparingReply') })
      expect(options.scrollBottom).toHaveBeenCalledWith(true)
      expect(fetch).not.toHaveBeenCalled()
    } finally {
      scroll.resolve()
      await sending
    }
  })

  it('运行状态查询和队列写入都未完成时立即入队，重复发送空输入不会新增条目', async () => {
    const options = createOptions([])
    const state = Promise.withResolvers<{ status: string }>()
    const write = Promise.withResolvers<void>()
    const resume = vi.fn((_id: number, _runId: string, signal: AbortSignal) => new ReadableStream<Uint8Array>({
      start(controller) { signal.addEventListener('abort', () => controller.close(), { once: true }) },
    }))
    options.runAccess = {
      readState: () => state.promise, resume,
      cancel: vi.fn(), readHistory: vi.fn(), createSession: vi.fn(), send: vi.fn(),
    }
    const patch = vi.fn(() => write.promise)
    options.queueAccess = { patch, replace: vi.fn(), claim: vi.fn(), release: vi.fn() }
    const stream = useChatStream(options)
    const observing = stream.resumeStream(42, 'run-a')
    await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce())

    options.inputText.value = '仅排队一次'
    const sending = stream.send()
    try {
      expect(options.inputText.value).toBe('')
      await stream.send()
      expect(stream.pendingQueue.value).toMatchObject([{ text: '仅排队一次' }])
      await vi.waitFor(() => expect(patch).toHaveBeenCalledOnce())
    } finally {
      state.resolve({ status: 'running' })
      write.resolve()
      stream.abortCtrl.value?.abort()
      await Promise.all([observing, sending])
    }
  })

  it('流式正文更新在同一气泡中保持生成态，流结束后恢复静态展示', async () => {
    const options = createOptions([])
    const stream = useChatStream(options)
    const body = new TransformStream<Uint8Array>()
    const writer = body.writable.getWriter()
    const encoder = new TextEncoder()
    const write = (event: object) => writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body.readable)))

    const running = stream.resumeStream(42)
    const first = item('text-a', 'assistant', 1, { text: '第一段' })
    try {
      await write({ type: 'display_event', item: first })
      await vi.waitFor(() => expect(options.messages.value[0]).toMatchObject({ text: '第一段', streaming: true }))
      const id = options.messages.value[0].id

      await write({ type: 'display_event', item: { ...first, text: '第一段，新文字', updatedAt: '2026-01-01T01:03:00Z' } })
      await vi.waitFor(() => expect(options.messages.value).toMatchObject([{ id, text: '第一段，新文字', streaming: true }]))
      await write({ type: 'done' })
    } finally {
      await writer.abort()
      await running
    }
    expect(options.playIncomingMessageSfx).toHaveBeenCalledTimes(1)
    expect(options.playIncomingMessageSfx).toHaveBeenCalledWith(42, 'run-a')
    expect(options.messages.value[0]).toMatchObject({ text: '第一段，新文字', streaming: false })
  })

  it.each([[false, true], [true, true], [false, false], [true, false]])('引导与模型读入回执乱序时只显示一条消息（先读入 %s，快捷发送 %s）', async (readFirst, shortcut) => {
    const options = createOptions([])
    const body = new TransformStream<Uint8Array>()
    const writer = body.writable.getWriter()
    const write = (event: object) => writer.write(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
    options.httpStream = {
      resume: async () => new Response(body.readable),
      send: vi.fn(),
    }
    const receipt = Promise.withResolvers<{ accepted: boolean }>()
    const steer = vi.fn(() => receipt.promise)
    options.queueAccess = { steer, patch: vi.fn(), replace: vi.fn(), claim: vi.fn(), release: vi.fn() }
    const stream = useChatStream(options)
    const running = stream.resumeStream(42, 'run-a')
    try {
      await write({ type: 'round_start', run_id: 'run-a', round_id: 'r1' })
      options.inputText.value = '调整方向'
      if (!shortcut) stream.restorePendingQueueForSession(42, [{
        key: 1, queue_id: 'session-42', session_id: 42, text: '调整方向', attachments: [], references: [],
      }])
      const steering = shortcut ? stream.send({ steer: true }) : stream.steerQueued('session-42', 1)
      const key = stream.pendingQueue.value[0]!.key
      const read = () => write({ type: 'round_start', run_id: 'run-a', round_id: 'r2', steered: [{ key, text: '调整方向' }] })
      await vi.waitFor(() => expect(steer).toHaveBeenCalledOnce())
      if (readFirst) {
        await read()
        await vi.waitFor(() => expect(stream.pendingQueue.value).toEqual([]))
      }
      receipt.resolve({ accepted: true })
      await steering
      expect(steer).toHaveBeenCalledWith('session-42', 42, key, 'run-a')
      expect(options.messages.value).toMatchObject([{ role: 'user', text: '调整方向' }])
      if (!readFirst) await read()
      await vi.waitFor(() => expect(stream.pendingQueue.value).toEqual([]))
      expect(options.messages.value).toHaveLength(1)
      await write({ type: 'done', run_id: 'run-a' })
    } finally {
      await writer.abort()
      await running
    }
  })

  it('运行结束后晚到的队列快照不会再次派发历史中已读入的引导', async () => {
    const options = createOptions([{ id: 1, role: 'user', text: '调整方向', time: '', dbId: 12, clientMessageId: 'steer:run-a:1' }])
    const claim = vi.fn()
    options.queueAccess = { claim, release: vi.fn(), patch: vi.fn(), replace: vi.fn() }
    const stream = useChatStream(options)
    stream.restorePendingQueueForSession(42, [{
      key: 1, queue_id: 'session-42', session_id: 42, text: '调整方向', attachments: [], references: [], steering: true,
    }])
    expect(stream.pendingQueue.value).toEqual([])
    await stream.drainPendingQueue()
    expect(claim).not.toHaveBeenCalled()
    expect(options.messages.value).toHaveLength(1)
  })

  it('桌面待发模型不可用时释放未消费的认领并保留消息', async () => {
    const options = createOptions([])
    const release = vi.fn(async () => true)
    const send = vi.fn(() => sseResponse([{ type: 'error', message: '模型不可用' }, { type: 'done' }]).body!)
    options.runAccess = {
      readState: async () => ({ status: 'idle' }),
      resume: () => { throw new Error('不应续看') },
      cancel: async () => ({ outcome: 'already_completed' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
      send,
    }
    options.queueAccess = {
      replace: vi.fn(async () => {}), patch: vi.fn(async () => {}),
      claim: vi.fn(async () => ({ claim_token: 'synthetic-claim' })), release,
    }
    const stream = useChatStream(options)
    stream.restorePendingQueueForSession(42, [{
      key: 1, queue_id: 'session-42', session_id: 42, text: '合成待发消息',
      attachments: [], references: [], modelId: 'unavailable-model', claimed: true,
    }])
    await stream.drainPendingQueue()
    expect(send).toHaveBeenCalledOnce()
    expect(release).toHaveBeenCalledWith('session-42', 42, 1, 'synthetic-claim')
    expect(stream.pendingQueue.value).toMatchObject([{ key: 1, modelId: 'unavailable-model', claimed: false }])
  })

  it('取回编辑期间暂停认领，写入成功后无需等刷新，旧快照也不会重新排队', async () => {
    const options = createOptions([])
    const write = Promise.withResolvers<void>()
    const patch = vi.fn(() => write.promise)
    const claim = vi.fn(async () => ({ claim_token: null }))
    const refresh = Promise.withResolvers<{ items: [] }>()
    options.readPendingQueue = () => refresh.promise
    options.queueAccess = {
      replace: vi.fn(async () => {}), patch,
      claim, release: vi.fn(async () => {}),
    }
    const stream = useChatStream(options)
    const entry = { key: 1, queue_id: 'session-42', session_id: 42, text: '原正文', attachments: [], references: [] }
    stream.restorePendingQueueForSession(42, [entry])
    const take = { kind: 'take', key: 1, expectedText: '原正文' } as const
    const taking = stream.changeQueued('session-42', take)
    try {
      await vi.waitFor(() => expect(patch).toHaveBeenCalledWith('session-42', 42, [], [], take))
      await stream.drainPendingQueue()
      expect(claim).not.toHaveBeenCalled()
      write.resolve()
      expect(await taking).toBe(true)
      stream.restorePendingQueueForSession(42, [entry])
      expect(stream.pendingQueue.value).toEqual([])
    } finally {
      write.resolve()
      refresh.resolve({ items: [] })
    }
  })

  it('桌面认领期间切换会话时，后台发送确认只清除原会话的待发消息', async () => {
    const sessionId = ref<number | null>(42)
    const options = createOptions([], sessionId)
    const release = vi.fn(async () => false)
    options.runAccess = {
      readState: async () => ({ status: 'idle' }),
      resume: () => { throw new Error('不应续看') },
      cancel: async () => ({ outcome: 'already_completed' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
      send: ({ id, clientMessageId }) => sseResponse([
        { type: 'session_id', session_id: id, client_message_id: clientMessageId },
        { type: 'done' },
      ]).body!,
    }
    options.queueAccess = {
      replace: vi.fn(async () => {}), patch: vi.fn(async () => {}), release,
      claim: vi.fn(async () => {
        sessionId.value = 84
        return { claim_token: 'synthetic-claim' }
      }),
    }
    const stream = useChatStream(options)
    stream.restorePendingQueueForSession(42, [{
      key: 1, queue_id: 'session-42', session_id: 42, text: '合成待发消息', attachments: [], references: [],
    }])
    await stream.drainPendingQueue()
    expect(stream.pendingQueue.value).toEqual([])
    expect(options.messages.value).toEqual([])
    expect(sessionId.value).toBe(84)
    expect(release).not.toHaveBeenCalled()
    stream.restorePendingQueueForSession(42, [
      { key: 1, queue_id: 'session-42', session_id: 42, text: '合成待发消息', attachments: [], references: [] },
      { key: 2, queue_id: 'session-42', session_id: 42, text: '仍在排队', attachments: [], references: [] },
    ])
    expect(stream.pendingQueue.value.map(item => item.key)).toEqual([2])
  })

  it('桌面恢复的待发消息使用原模型和认领时的最新正文', async () => {
    const options = createOptions([])
    const send = vi.fn(() => sseResponse([{ type: 'done' }]).body!)
    options.runAccess = {
      readState: async () => ({ status: 'idle' }),
      resume: () => { throw new Error('不应续看') },
      cancel: async () => ({ outcome: 'already_completed' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
      send,
    }
    options.queueAccess = {
      replace: vi.fn(async () => {}),
      patch: vi.fn(async () => {}),
      claim: vi.fn(async () => ({ claim_token: 'synthetic-claim', text: '另一端保存的正文' })),
      release: vi.fn(async () => {}),
    }
    const stream = useChatStream(options)
    stream.restorePendingQueueForSession(42, [{
      key: 1, queue_id: 'session-42', session_id: 42, text: '合成待发消息',
      attachments: [], references: [], modelId: 'queued-model',
    }])
    await stream.drainPendingQueue()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      id: 42, text: '另一端保存的正文', modelId: 'queued-model',
      queueClaim: { key: 1, token: 'synthetic-claim' },
    }), expect.any(AbortSignal))
  })

  it('桌面交互回复已完成时，按指定运行重放并呈现回答', async () => {
    const options = createOptions([])
    const readState = vi.fn(async () => ({ runId: 'run-a', status: 'completed' }))
    const resume = vi.fn(() => sseResponse([
      { type: 'display_event', item: item('replayed-reply', 'assistant', 1, { text: '合成交互已续跑' }) },
      { type: 'done' },
    ]).body!)
    options.runAccess = {
      readState, resume,
      cancel: async () => ({ outcome: 'already_completed' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
      send: () => { throw new Error('不应创建新运行') },
    }
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await useChatStream(options).resumeStream(42, 'run-a')
    expect(resume).toHaveBeenCalledWith(42, 'run-a', expect.any(AbortSignal))
    expect(readState).not.toHaveBeenCalled()
    expect(fetch).not.toHaveBeenCalled()
    expect(options.messages.value).toEqual([
      expect.objectContaining({ text: '合成交互已续跑', runId: 'run-a', streaming: false }),
    ])
  })

  it('同一事件快照重复到达仍保持时间、位置，正文按版本替换而非累加', async () => {
    const first = item('text-a', 'assistant', 1, { text: '已生成', roundId: 'r1' })
    const tool = item('tool-a', 'tool', 2, { toolCallId: 'c1', toolName: 'shell', toolStatus: 'success' })
    const options = createOptions(mapSessionMessageDelta({ timelineEvents: [first, tool] }, (() => { let id = 1; return () => id++ })(), role => ({ role })))
    const before = options.messages.value.map(message => [message.id, message.time, message._timelineOrder])
    const stream = useChatStream(options)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: first }, { type: 'display_event', item: first },
      { type: 'display_event', item: { ...first, text: '已生成完整正文', updatedAt: '2026-01-01T01:03:00Z' } },
      { type: 'done' },
    ])))
    await stream.resumeStream(42)
    expect(options.messages.value.map(message => [message.id, message.time, message._timelineOrder])).toEqual(before)
    expect(options.messages.value[0].text).toBe('已生成完整正文')
    expect(options.messages.value).toHaveLength(2)
  })

  it.each(['usage_threshold', 'history_finalization'])('续接时显示整理上下文（%s）', async reason => {
    const options = createOptions([])
    const compacting = { kind: 'text' as const, label: '正在整理上下文…' }
    options.contextCompactingItem = () => compacting
    const stream = useChatStream(options)
    const body = new TransformStream<Uint8Array>()
    const writer = body.writable.getWriter()
    const send = (event: object) => writer.write(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body.readable)))

    const running = stream.resumeStream(42, 'run-im')
    try {
      await send({ type: '_context_compaction', phase: 'started', reason })
      await vi.waitFor(() => expect(options.setStatus).toHaveBeenLastCalledWith(compacting))
      if (reason === 'history_finalization') {
        await send({ type: 'done', run_id: 'run-im' })
        await vi.waitFor(() => expect(stream.streaming.value).toBe(false))
      } else {
        await send({ type: '_context_compaction', phase: 'completed', applied: false })
        await vi.waitFor(() => expect(options.setStatus).toHaveBeenLastCalledWith({ kind: 'text', label: i18n.global.t('chatUi.preparingReply') }))
      }
    } finally {
      await writer.close().catch(() => {}) // 收到终态时读取端可能已关闭。
      await running
    }
  })

  it.each([false, true])('新一轮只在收到当前轮的模型思考事件后显示思考（收到思考事件：%s）', async hasThinkingEvent => {
    const options = createOptions([])
    const updateSidebarRun = vi.fn()
    options.updateSidebarRun = updateSidebarRun
    const stream = useChatStream(options)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: item('text-first', 'assistant', 1, { text: '上一轮回复' }) },
      { type: 'round_start', run_id: 'run-a', round_id: 'r2' },
      ...(hasThinkingEvent ? [
        { type: 'provider_thinking', run_id: 'run-a', round_id: 'r1' },
        { type: 'provider_thinking', run_id: 'run-a', round_id: 'r2' },
      ] : []),
      { type: 'display_event', item: item('text-next', 'assistant', 2, { text: '新一轮回复', roundId: 'r2' }) },
      { type: 'provider_thinking', run_id: 'run-a', round_id: 'r2' },
      { type: 'done' },
    ])))
    await stream.resumeStream(42)
    expect(updateSidebarRun.mock.calls).toEqual([[42, 'run-a', true], [42, 'run-a', false]])
    const statusCalls = vi.mocked(options.setStatus).mock.invocationCallOrder
    const clearCalls = vi.mocked(options.clearStatus).mock.invocationCallOrder
    expect(vi.mocked(options.setStatus).mock.calls.slice(1)).toEqual([
      [{ kind: 'text', label: i18n.global.t('chatUi.preparingReply') }],
      ...(hasThinkingEvent ? [[{ kind: 'model', label: i18n.global.t('chatUi.modelThinking') }]] : []),
    ])
    expect(statusCalls[1]).toBeGreaterThan(clearCalls[1]!)
    expect(statusCalls[1]).toBeLessThan(clearCalls[2]!)
  })

  it('已知余额不足时保留草稿和附件，不启动请求或显示准备状态', async () => {
    const options = createOptions([])
    options.inputText.value = '尚未发送的内容'
    const attachments = [{ attach_id: 'draft', name: '测试附件' }] as typeof options.pendingAtt.value
    options.pendingAtt.value = attachments
    const send = vi.fn()
    const createSession = vi.fn()
    options.runAccess = {
      checkSendCredits: vi.fn(async () => true), send, createSession,
    } as unknown as NonNullable<typeof options.runAccess>
    const stream = useChatStream(options)
    await stream.send()
    expect(options.runAccess.checkSendCredits).toHaveBeenCalledWith(42, undefined)
    expect(options.inputText.value).toBe('尚未发送的内容')
    expect(options.pendingAtt.value).toEqual(attachments)
    expect(options.messages.value).toEqual([])
    expect(options.setStatus).not.toHaveBeenCalled()
    expect(stream.streaming.value).toBe(false)
    expect(send).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
  })

  it.each(['发送', '续看'])('%s时余额不足在轮次开始后结束，期间不显示模型思考', async mode => {
    const send = mode === '发送'
    const options = createOptions(send ? [] : [{ id: 42, dbId: 42, role: 'user', text: '测试消息', time: '12:00' }])
    if (send) options.inputText.value = '测试消息'
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      ...(send ? [{ type: 'session_id', session_id: 42, run_id: 'run-a', user_message_id: 42 }] : []),
      { type: 'round_start', run_id: 'run-a', round_id: 'r1' },
      { type: 'error', user_message_id: 42, run_outcome: { status: 'failed', errorCode: 'insufficient_credits' } },
      { type: 'done', run_id: 'run-a' },
    ])))
    const stream = useChatStream(options)
    if (send) await stream.send()
    else await stream.resumeStream(42)
    expect(options.setStatus).not.toHaveBeenCalledWith({ kind: 'model', label: i18n.global.t('chatUi.modelThinking') })
    expect(options.messages.value[0].runOutcome).toMatchObject({ status: 'failed', errorCode: 'insufficient_credits' })
    expect(stream.streaming.value).toBe(false)
  })

  it('收到流终态时刷新会话运行态，修复丢失独立完成通知后的侧栏动画残留', async () => {
    const options = createOptions([])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([{ type: 'done' }])))

    await useChatStream(options).resumeStream(42)

    expect(options.fetchSessions).toHaveBeenCalledOnce()
  })

  it('已收到终态时立即退出生成态，历史尚未返回且传输未关闭也能继续输入', async () => {
    const options = createOptions([])
    const history = Promise.withResolvers<Awaited<ReturnType<typeof agentApi.getMessages>>>()
    vi.mocked(agentApi.getMessages).mockReturnValue(history.promise)
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const events = [
          { type: 'display_event', item: item('text-a', 'assistant', 1, { text: '最终回复' }) },
          { type: 'done', run_id: 'run-a' },
        ]
        controller.enqueue(new TextEncoder().encode(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('')))
      },
      cancel,
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    const stream = useChatStream(options)
    const observing = stream.resumeStream(42, 'run-a')
    try {
      await vi.waitFor(() => expect(agentApi.getMessages).toHaveBeenCalledOnce())
      expect(stream.streaming.value).toBe(false)
      expect(options.messages.value[0]).toMatchObject({ text: '最终回复', streaming: false })
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      history.reject(new Error('合成历史读取失败'))
    }
    await observing
    expect(stream.abortCtrl.value).toBeNull()
  })

  it.each([false, true])('丢失桌面终态时只清理仍属于当前视图的续看流（切换会话=%s）', async switchSession => {
    const options = createOptions([])
    let viewGeneration = 0
    options.getViewGeneration = () => viewGeneration
    options.updateSidebarRun = vi.fn()
    const state = Promise.withResolvers<{ status: string }>()
    const cancel = vi.fn()
    const resume = vi.fn((_id: number, _runId: string, signal: AbortSignal) => new ReadableStream<Uint8Array>({
      start(controller) { signal.addEventListener('abort', () => controller.close(), { once: true }) },
    }))
    options.runAccess = {
      cancel, readState: () => state.promise, resume,
      readHistory: vi.fn(), createSession: vi.fn(), send: vi.fn(),
    }
    const stream = useChatStream(options)
    const observing = stream.resumeStream(42, 'run-a')
    await vi.waitFor(() => expect(resume).toHaveBeenCalledOnce())
    const reconciling = stream.reconcileStaleStreaming(viewGeneration)
    let observingNew: Promise<void> | undefined
    if (switchSession) {
      viewGeneration++
      options.sessionId.value = 43
      observingNew = stream.resumeStream(43, 'run-b')
    }
    state.resolve({ status: 'idle' })
    expect(await reconciling).toBe(!switchSession)
    expect(stream.streaming.value).toBe(switchSession)
    expect(cancel).not.toHaveBeenCalled()
    if (switchSession) {
      expect(options.updateSidebarRun).not.toHaveBeenCalled()
      stream.abortCtrl.value?.abort()
    } else {
      expect(options.updateSidebarRun).toHaveBeenCalledExactlyOnceWith(42, 'run-a', false)
    }
    await Promise.all([observing, observingNew])
  })

  it('完成通知按 run 接替历史，删除临时段并保留其他 run 和下一条用户消息', async () => {
    const old = item('text-a', 'assistant', 1, { text: '临时内容' })
    const saved = item('text-a', 'assistant', 1, { text: '最终内容' })
    const options = createOptions([
      { id: 1, role: 'user', text: '下一条消息', time: '10:00', _timelineOrder: 99000000 },
      { id: 2, role: 'ai', text: '其他 run', runId: 'run-other', time: '09:00', _timelineOrder: 1 },
    ])
    const history = vi.spyOn(agentApi, 'getMessages').mockResolvedValue({ timelineEvents: [saved] } as never)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: old },
      { type: 'display_event', item: item('temporary', 'assistant', 2, { text: '临时多余段' }) },
      { type: 'done' }, { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(history).toHaveBeenCalledExactlyOnceWith(42, { runId: 'run-a', limit: 200 })
    expect(options.messages.value.map(message => message.text)).toEqual(['其他 run', '最终内容', '下一条消息'])
  })

  it('续看重放时保留恢复的确认凭据，收尾时以已结束的历史卡片接替', async () => {
    const tool = item('tool-a', 'tool', 1, { toolCallId: 'c1', toolStatus: 'success' })
    const restored = {
      id: 17, title: '合成确认卡', kind: 'confirm', tool_call_id: 'c1',
      created_at: '2026-01-01T01:02:01Z', options: [{ id: 'confirm', token: 'renewed' }],
    }
    const options = createOptions(mapSessionMessageDelta({ interactions: [restored] }, () => 7, role => ({ role })))
    const history = vi.spyOn(agentApi, 'getMessages').mockImplementation(async () => {
      expect(options.messages.value.find(message => message.id === 7)?.interaction?.options[0]?.token).toBe('renewed')
      return { timelineEvents: [tool], interactions: [{ ...restored, options: [], resolved: true }] } as never
    })
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: tool },
      { type: 'interaction_required', prompt_id: 17, ...restored, options: [{ id: 'confirm', token: 'expired' }] },
      { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(history).toHaveBeenCalledOnce()
    expect(options.messages.value.map(message => message.role)).toEqual(['tool', 'interaction'])
    expect(options.messages.value[1]).toMatchObject({ id: 7, interaction: { resolved: true, options: [] } })
  })

  it('等待确认结束观察流时保留本轮正文和工具卡，且继续用独立确认卡展示', async () => {
    const options = createOptions([])
    const history = vi.spyOn(agentApi, 'getMessages').mockResolvedValue({
      messages: [{ id: 42, role: 'user', content: '合成请求', runId: 'run-a' }],
    } as never)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: item('text-a', 'assistant', 1, { text: '确认前的正文' }) },
      { type: 'display_event', item: item('tool-a', 'tool', 2, { toolCallId: 'c1', toolStatus: 'waiting' }) },
      { type: 'interaction_required', prompt_id: 17, kind: 'confirm', title: '合成确认', tool_call_id: 'c1',
        options: [{ id: 'confirm', token: 'synthetic' }] },
      { type: 'done', run_id: 'run-a', waiting_for_interaction: true },
    ])))
    await useChatStream(options).resumeStream(42, 'run-a')
    expect(history).not.toHaveBeenCalled()
    expect(options.messages.value).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: 'ai', text: '确认前的正文', streaming: false }),
      expect.objectContaining({ role: 'tool', toolCallId: 'c1', toolStatus: 'waiting' }),
      expect.objectContaining({ role: 'interaction', interaction: expect.objectContaining({ promptId: 17 }) }),
    ]))
    expect(options.messages.value).toHaveLength(3)
  })

  it('续看收到已回答卡片时清除旧按钮并保持侧栏运行态', async () => {
    const restored = {
      id: 17, title: '合成提问', kind: 'question', run_id: 'run-a', allow_text_input: true,
      options: [{ id: 'confirm', token: 'obsolete' }],
    }
    const options = createOptions(mapSessionMessageDelta({ interactions: [restored] }, () => 7, role => ({ role })))
    const sidebar = vi.fn()
    options.updateSidebarRun = sidebar
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'round_start', run_id: 'run-a', round_id: 'r1' },
      { type: 'interaction_required', ...restored, prompt_id: 17, resolved: true, options: [], response_text: '小北' },
      { type: 'round_start', run_id: 'run-a', round_id: 'r2' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(sidebar.mock.calls).toEqual([[42, 'run-a', true], [42, 'run-a', true]])
    expect(options.messages.value[0]).toMatchObject({
      id: 7, interaction: { resolved: true, options: [], responseText: '小北' },
    })
  })

  it('并行工具各自更新同一事件，不重置首次时间和顺序', async () => {
    const events = [
      item('tool-a', 'tool', 1, { toolName: 'shell', toolCallId: 'a', toolStatus: 'running' }),
      item('tool-b', 'tool', 2, { toolName: 'shell', toolCallId: 'b', toolStatus: 'running' }),
      item('tool-b', 'tool', 2, { toolName: 'shell', toolCallId: 'b', toolStatus: 'success', toolDurationMs: 12 }),
      item('tool-a', 'tool', 1, { toolName: 'shell', toolCallId: 'a', toolStatus: 'error', toolDurationMs: 20 }),
    ]
    const options = createOptions([])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([...events.map(item => ({ type: 'display_event', item })), { type: 'done' }])))
    await useChatStream(options).resumeStream(42)
    expect(options.messages.value.map(message => [message.toolCallId, message.toolStatus, message.toolDurationMs])).toEqual([['a', 'error', 20], ['b', 'success', 12]])
  })

  it('续看时先直接展示回放正文，同一气泡收到实时增量后才启用流式动画', async () => {
    const options = createOptions([])
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { controller = c } })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))
    const consuming = useChatStream(options).resumeStream(42)
    function emit(text: string, replayed: boolean) {
      const event = { type: 'display_event', replayed, item: item('reply', 'assistant', 1, { text }) }
      controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\n\n'))
    }
    try {
      emit('已恢复', true)
      await vi.waitFor(() => expect(options.messages.value).toMatchObject([{ text: '已恢复', streaming: false }]))
      const id = options.messages.value[0].id
      emit('已恢复，继续输出', false)
      await vi.waitFor(() => expect(options.messages.value).toMatchObject([{ id, text: '已恢复，继续输出', streaming: true }]))
    } finally {
      controller.close()
      await consuming
    }
  })

  it('续接时历史工具保留在时间线，但只有实时工具进入打字状态', async () => {
    const historyLabel = '合成历史工具'
    const liveLabel = '合成实时工具'
    const tool = (id: string, order: number, label: string) => item(id, 'tool', order, {
      toolName: 'shell', toolCallId: id, toolStatus: 'running', shellDescription: label,
    })
    const options = createOptions([])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', replayed: true, item: tool('past', 1, historyLabel) },
      { type: 'display_event', item: tool('live', 2, liveLabel) },
      { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(options.messages.value.map(message => [message.toolCallId, message._replayedTool]))
      .toEqual([['past', true], ['live', false]])
    expect(options.setStatus).not.toHaveBeenCalledWith({ kind: 'text', label: historyLabel })
    expect(options.setStatus).toHaveBeenCalledWith({ kind: 'text', label: liveLabel })
  })

  it('补发一百次工具调用时批量提交最新状态，再交付实时工具', async () => {
    const options = createOptions([])
    const snapshots: ChatMessage[][] = []
    const stop = watch(options.messages, messages => snapshots.push(messages.slice()), { flush: 'sync' })
    const replayed = Array.from({ length: 100 }, (_, index) =>
      ['running', 'success'].map(toolStatus => ({
        type: 'display_event', replayed: true, item: item(String(index), 'tool', index, {
          toolName: 'shell', toolCallId: String(index), toolStatus,
        }),
      }))).flat()
    const events = [...replayed, { type: 'display_event', item: item('live', 'tool', 101, {
      toolName: 'shell', toolCallId: 'live', toolStatus: 'running',
    }) }, { type: 'done' }]
    // 每条事件放在独立 SSE 传输块中，批次不依赖网络分块方式。
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
      start(controller) {
        for (const event of events)
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))
        controller.close()
      },
    }))))
    try {
      await useChatStream(options).resumeStream(42)
      expect(snapshots.map(messages => messages.length)).toEqual([100, 101])
      expect(snapshots[0]?.every(message => message._replayedTool && message.toolStatus === 'success')).toBe(true)
      expect(snapshots[1]?.at(-1)).toMatchObject({ toolCallId: 'live', _replayedTool: false })
    } finally { stop() }
  })

  it('只给实时成图标记一次完成动效，历史回放直接显示结果', async () => {
    const options = createOptions([])
    const result = (id: string, sequence: number) => item(id, 'assistant', sequence, {
      generatedImageToolCallId: id, files: [{ attach_id: id, kind: 'image' }],
    })
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', replayed: true, item: result('past', 1) },
      { type: 'display_event', item: result('live', 2) },
      { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    const files = options.messages.value.flatMap(message => message.files ?? [])
    expect(files.map(takeGeneratedImageMotion)).toEqual([false, true])
    expect(files.map(takeGeneratedImageMotion)).toEqual([false, false])
  })

  it('工具事件状态和刷新后的卡片都使用管理员覆盖标签', async () => {
    const label = '正在核对已有项目'
    const tool = item('custom-tool', 'tool', 1, { toolName: 'list_projects', toolCallId: 'projects',
      toolStatus: 'running', toolLabelOverride: label })
    const finished = { ...tool, toolStatus: 'success' }
    vi.mocked(agentApi.getMessages).mockResolvedValue({ timelineEvents: [finished] } as never)
    const options = createOptions([])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: tool }, { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(options.setStatus).toHaveBeenCalledWith({ kind: 'text', label })
    expect(options.messages.value).toEqual([expect.objectContaining({ toolStatus: 'success', toolLabelOverride: label })])
  })

  it('同一附件事件重复重放不产生第二张文件卡', async () => {
    const file = item('file-a', 'assistant', 1, { files: [{ file_id: 19 }] })
    const options = createOptions([])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'display_event', item: file }, { type: 'display_event', item: file }, { type: 'done' },
    ])))
    await useChatStream(options).resumeStream(42)
    expect(options.messages.value).toHaveLength(1)
    expect(options.messages.value[0].files).toEqual([{ file_id: 19 }])
  })

  it('网页 open_item 副作用仍仅交给发起标签页', async () => {
    const options = createOptions([])
    options.onOpenItem = vi.fn()
    options.inputText.value = '打开合成文件'
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'tool_done', name: 'open_item', status: 'success', origin_client_id: CLIENT_ID, result: { ok: true, open_in_browser: true, link: 'gugu://open-object/file/personal/合成1.txt' } },
      { type: 'tool_done', name: 'open_item', status: 'success', origin_client_id: 'another-tab', result: { ok: true, open_in_browser: true, link: 'gugu://open-object/file/personal/合成2.txt' } },
      { type: 'done' },
    ])))
    await useChatStream(options).send()
    expect(options.onOpenItem).toHaveBeenCalledOnce()
    expect(options.onOpenItem).toHaveBeenCalledWith({ kind: 'file', id: 'personal/合成1.txt' })
  })

  it('自动模式命令完成后刷新偏好，避免聊天开关与服务端设置脱节', async () => {
    const options = createOptions([])
    options.inputText.value = '/auto on'
    options.onAutomaticModeCommand = vi.fn(async () => {})
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([{ type: 'done' }])))

    await useChatStream(options).send()

    expect(options.onAutomaticModeCommand).toHaveBeenCalledOnce()
  })

  it.each([
    ['Web', true], ['Web', false], ['桌面', true], ['桌面', false],
  ] as const)('%s 仅在普通消息被接收后收起先前的问题（%s）', async (platform, accepted) => {
    const question = (id: number) => ({
      id, kind: 'question', title: '合成问题', options: [{ id: '__cancel_questions__', token: 'synthetic' }],
    })
    const options = createOptions(mapSessionMessageDelta({ interactions: [question(17)] }, () => 7, role => ({ role })))
    options.inputText.value = '直接回复'
    const response = () => sseResponse(accepted ? [
      { type: 'session_id', session_id: 42, run_id: 'run-a', user_message_id: 73 },
      { type: 'interaction_required', ...question(18), prompt_id: 18 },
      { type: 'done', waiting_for_interaction: true },
    ] : [{ type: 'error', message: '合成错误' }])
    if (platform === '桌面') options.runAccess = {
      readState: async () => ({ status: 'idle' }),
      resume: vi.fn(), cancel: vi.fn(), readHistory: vi.fn(), createSession: vi.fn(),
      send: () => response().body!,
    }
    else vi.stubGlobal('fetch', vi.fn(async () => response()))

    await useChatStream(options).send()

    expect(options.messages.value.filter(message => message.role === 'interaction').map(message => message.interaction?.promptId))
      .toEqual(accepted ? [18] : [17])
  })

  it('发送时为乐观气泡和服务端请求分配同一客户端消息身份', async () => {
    const options = createOptions([])
    options.inputText.value = '架构身份测试'
    let requestBody: Record<string, unknown> | undefined
    vi.stubGlobal('fetch', vi.fn(async (_input, init) => {
      requestBody = JSON.parse(String(init?.body))
      return sseResponse([
        { type: 'session_id', session_id: 42, user_message_id: 73 },
        { type: 'done' },
      ])
    }))

    await useChatStream(options).send()

    expect(typeof requestBody?.client_message_id).toBe('string')
    const userMessages = options.messages.value.filter(message => message.role === 'user')
    expect(userMessages).toHaveLength(1)
    expect(userMessages[0]).toMatchObject({
      role: 'user', dbId: 73,
      clientMessageId: requestBody?.client_message_id,
      _syncKey: `client:${requestBody?.client_message_id}`,
    })
  })

  it('失败终态更新原用户消息且不伪造 assistant 错误消息', async () => {
    const userMessage: ChatMessage = { id: 7, dbId: 42, role: 'user', text: '测试请求', time: '12:00' }
    const options = createOptions([userMessage])
    const stream = useChatStream(options)
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

    const consuming = stream.resumeStream(42)
    sseController.enqueue(new TextEncoder().encode(
      'data: {"type":"error","user_message_id":42,"run_outcome":{"status":"failed","errorCode":"provider_unavailable","messageKey":"chatUi.providerUnavailable","messageParams":{"tag":"500"}}}\n\n',
    ))
    sseController.close()
    await consuming

    expect(userMessage.runOutcome).toMatchObject({
      status: 'failed', errorCode: 'provider_unavailable',
      messageKey: 'chatUi.providerUnavailable',
    })
    expect(options.messages.value.filter(message => message.role === 'ai')).toHaveLength(0)
  })

  it('请求取消时保留 SSE，收到取消终态后将运行中的工具卡收口', async () => {
    const toolMessage: ChatMessage = {
      id: 1, role: 'tool', text: '', time: '12:00', toolStatus: 'running',
      toolCallId: 'call-current', runId: 'run-current',
    }
    const unrelatedToolMessage: ChatMessage = {
      id: 2, role: 'tool', text: '', time: '12:00', toolStatus: 'running',
      toolCallId: 'call-old', runId: 'run-old',
    }
    const options = createOptions([toolMessage, unrelatedToolMessage])
    const stream = useChatStream(options)
    const cancel = vi.spyOn(agentApi, 'cancelSession').mockResolvedValue({} as never)
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

    const consuming = stream.resumeStream(42)
    const controller = stream.abortCtrl.value
    expect(controller).not.toBeNull()
    stream.stopStreaming()
    stream.stopStreaming()

    expect(cancel).toHaveBeenCalledWith('42')
    expect(cancel).toHaveBeenCalledTimes(1)
    expect(controller?.signal.aborted).toBe(false)

    sseController.enqueue(new TextEncoder().encode(
      'data: {"type":"round_start","run_id":"run-current","tool_call_id":"call-current","name":"shell","status":"running"}\n\n'
      + 'data: {"type":"done","run_id":"run-current","cancelled":true}\n\n',
    ))
    sseController.close()
    await consuming

    expect(toolMessage.toolStatus).toBe('cancelled')
    expect(unrelatedToolMessage.toolStatus).toBe('running')
    expect(options.setStatus).toHaveBeenCalledWith({
      kind: 'text', label: i18n.global.t('chatUi.runInterrupted'),
    })
  })

  it('取消请求到达时 run 已结束，提示来不及中断', async () => {
    const sessionId = ref<number | null>(42)
    const options = createOptions([], sessionId)
    const stream = useChatStream(options)
    vi.spyOn(agentApi, 'cancelSession').mockResolvedValue({
      ok: true, active: false, recovered: false, cancelled_locally: false,
      outcome: 'already_completed',
    })
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

    const consuming = stream.resumeStream(42)
    stream.stopStreaming()
    await Promise.resolve()
    expect(options.setStatus).toHaveBeenCalledWith({
      kind: 'text', label: i18n.global.t('chatUi.cancelTooLate'),
    })
    sseController.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n'))
    sseController.close()
    await consuming
  })

  it('远端取消未确认时提示本地停止且远端状态未知', async () => {
    const options = createOptions([])
    const stream = useChatStream(options)
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

    const consuming = stream.resumeStream(42)
    sseController.enqueue(new TextEncoder().encode(
      'data: {"type":"done","cancelled":true,"remote_status_unknown":true}\n\n',
    ))
    sseController.close()
    await consuming
    expect(options.setStatus).toHaveBeenCalledWith({
      kind: 'text', label: i18n.global.t('chatUi.cancelRemoteUnknown'),
    })
  })

  it('桌面终态历史跨页时读取到该运行的用户消息', async () => {
    const options = createOptions([])
    const readHistory = vi.fn(async (_id: number, before?: number) => before === undefined
      ? {
        messages: [],
        timelineEvents: [item('saved-answer', 'assistant', 2, { text: '已保存回答' })],
        pagination: { hasMore: true, oldestId: 8 },
      }
      : {
        messages: [{ id: 42, role: 'user', content: '跨页问题', runId: 'run-a', timelineOrder: 42 }],
        pagination: { hasMore: true, oldestId: 7 },
      })
    options.runAccess = {
      readHistory,
      readState: async () => ({ runId: 'run-a', status: 'running' }),
      resume: () => sseResponse([{ type: 'done', run_id: 'run-a' }]).body!,
      cancel: async () => ({ outcome: 'already_completed' }),
      createSession: async () => ({ id: 42 }),
      send: () => { throw new Error('不应发送新消息') },
    }
    await useChatStream(options).resumeStream(42, 'run-a')
    expect(readHistory.mock.calls).toEqual([[42, undefined], [42, 8]])
    expect(options.messages.value.map(message => message.text)).toEqual(['跨页问题', '已保存回答'])
  })

  it('仅重放取消终态时按终态运行 ID 收尾工具，并校准同一运行历史', async () => {
    const options = createOptions([
      { id: 5, role: 'tool', text: '', time: '12:00', runId: 'older-run', toolStatus: 'success' },
      { id: 6, role: 'tool', text: '', time: '12:00', runId: 'run-a', toolStatus: 'waiting' },
    ])
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'done', run_id: 'run-a', cancelled: true },
    ])))
    await useChatStream(options).resumeStream(42, 'run-a')
    expect(options.messages.value.map(message => message.toolStatus)).toEqual(['success', 'cancelled'])
    expect(agentApi.getMessages).toHaveBeenCalledExactlyOnceWith(42, { runId: 'run-a', limit: 200 })
  })

  it.each(['run-a', 'another-run'])('发送确认后流断开，仅续看匹配的持久运行（%s）', async persistedRunId => {
    const options = createOptions([])
    const send = vi.fn(() => sseResponse([
      { type: 'session_id', session_id: 42, user_message_id: 42, run_id: 'run-a' },
      { type: 'error', message: '连接中断', delivery_interrupted: true },
    ]).body!)
    const resume = vi.fn(() => {
      const time = new Date(Date.now() + 1000).toISOString()
      return sseResponse([
        { type: 'display_event', item: item('recovered-answer', 'assistant', 1, { text: '已续看答复', createdAt: time, updatedAt: time }) },
        { type: 'done', run_id: 'run-a' },
      ]).body!
    })
    const readState = vi.fn(async () => ({ runId: persistedRunId, status: 'running' }))
    options.syncResumedHistory = vi.fn(async () => {})
    options.runAccess = {
      send, resume, readState,
      cancel: async () => ({ outcome: 'already_completed' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
    }
    options.inputText.value = '合成问题'
    await useChatStream(options).send()
    expect(send).toHaveBeenCalledOnce()
    expect(readState).toHaveBeenCalledExactlyOnceWith(42)
    if (persistedRunId === 'run-a') {
      expect(resume).toHaveBeenCalledExactlyOnceWith(42, 'run-a', expect.any(AbortSignal))
      expect(options.messages.value.map(message => message.text)).toEqual(['合成问题', '已续看答复'])
    } else {
      expect(resume).not.toHaveBeenCalled()
      expect(options.syncResumedHistory).toHaveBeenCalledExactlyOnceWith(42)
    }
  })

  it('桌面已存在会话的停止操作等待发送确认，并只取消本流绑定的运行', async () => {
    const options = createOptions([])
    const cancel = vi.fn(async () => ({ outcome: 'requested' }))
    const started = Promise.withResolvers<void>()
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(value) { controller = value } })
    options.runAccess = {
      cancel,
      readState: async () => ({ runId: 'another-run', status: 'running' }),
      readHistory: async () => ({ messages: [] }),
      createSession: async () => ({ id: 42 }),
      resume: () => { throw new Error('不应续看') },
      send() { started.resolve(); return body },
    }
    const stream = useChatStream(options)
    options.inputText.value = '合成问题'
    const sending = stream.send()
    await started.promise
    try {
      stream.stopStreaming()
      expect(cancel).not.toHaveBeenCalled()
      controller.enqueue(new TextEncoder().encode(
        'data: {"type":"session_id","session_id":42,"run_id":"submitted-run"}\n\n'
        + 'data: {"type":"done","run_id":"submitted-run","cancelled":true}\n\n',
      ))
    } finally {
      controller.close()
      await sending
    }
    expect(cancel).toHaveBeenCalledExactlyOnceWith(42, 'submitted-run')
  })

  it('新会话尚无 session_id 时等待绑定后再取消，保留取消终态并避免伪造空回复', async () => {
    const sessionId = ref<number | null>(null)
    const toolMessage: ChatMessage = {
      id: 1, role: 'tool', text: '', time: '12:00', toolStatus: 'running',
      toolCallId: 'call-current', runId: 'run-current',
    }
    const options = createOptions([toolMessage], sessionId)
    const stream = useChatStream(options)
    const cancel = vi.spyOn(agentApi, 'cancelSession').mockResolvedValue({} as never)
    vi.spyOn(trackApi, 'track').mockResolvedValue({} as never)
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    let notifyFetchStarted!: () => void
    const fetchStarted = new Promise<void>(resolve => { notifyFetchStarted = resolve })
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => {
      notifyFetchStarted()
      return new Response(body)
    }))

    options.inputText.value = '开始任务'
    const sending = stream.send()
    await fetchStarted
    const controller = stream.abortCtrl.value
    expect(controller).not.toBeNull()

    stream.stopStreaming()

    expect(controller?.signal.aborted).toBe(false)
    expect(cancel).not.toHaveBeenCalled()
    expect(options.setStatus).toHaveBeenCalledWith(expect.objectContaining({ kind: 'text' }))

    sseController.enqueue(new TextEncoder().encode(
      'data: {"type":"session_id","session_id":42,"user_message_id":73}\n\n'
      + 'data: {"type":"round_start","run_id":"run-current","tool_call_id":"call-current","name":"shell","status":"running"}\n\n'
      + 'data: {"type":"done","cancelled":true,"user_message_id":73,"run_outcome":{"status":"interrupted","errorCode":"cancelled"}}\n\n',
    ))
    sseController.close()
    await sending

    expect(cancel).toHaveBeenCalledWith('42')
    expect(toolMessage.toolStatus).toBe('cancelled')
    expect(options.messages.value.find(message => message.dbId === 73)?.runOutcome?.status).toBe('interrupted')
    expect(options.messages.value.some(message => message.text.includes('没有收到回复'))).toBe(false)
  })

  it.each([true, false])('工具轮没有正文时根据后台等待回执决定是否显示空回复提示（%s）', async backgroundWait => {
    const options = createOptions([])
    options.inputText.value = '查询资料'
    vi.spyOn(trackApi, 'track').mockResolvedValue({} as never)
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([
      { type: 'session_id', session_id: 42, user_message_id: 73, run_id: 'run-a' },
      { type: 'display_event', item: item('wait', 'tool', 1, { toolName: 'agent_wait', toolStatus: 'success' }) },
      { type: 'done', run_id: 'run-a', ...(backgroundWait ? { background_wait: true } : {}) },
    ])))

    await useChatStream(options).send()

    expect(options.messages.value.some(message => message.role === 'tool')).toBe(true)
    expect(options.messages.value.some(message => message.text === i18n.global.t('chatUi.noReply'))).toBe(!backgroundWait)
  })

  it('切到空白新对话后，旧连接结束也不插入空回复提示', async () => {
    const options = createOptions([])
    let viewGeneration = 0
    options.getViewGeneration = () => viewGeneration
    const stream = useChatStream(options)
    const fetchStarted = Promise.withResolvers<void>()
    const response = Promise.withResolvers<Response>()
    vi.stubGlobal('fetch', vi.fn(() => {
      fetchStarted.resolve()
      return response.promise
    }))
    options.inputText.value = '合成消息'
    const sending = stream.send()
    await fetchStarted.promise

    viewGeneration++
    options.sessionId.value = null
    options.messages.value = []
    response.resolve(sseResponse([{ type: 'done' }]))
    await sending

    expect(options.messages.value).toEqual([])
  })

  it('取消接口迟到失败时不覆盖已经到达的正常终态', async () => {
    const options = createOptions([])
    const stream = useChatStream(options)
    let rejectCancel!: (error: Error) => void
    const cancel = vi.spyOn(agentApi, 'cancelSession').mockReturnValue(new Promise((_, reject) => {
      rejectCancel = reject
    }) as never)
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body)))

    const consuming = stream.resumeStream(42)
    stream.stopStreaming()
    expect(cancel).toHaveBeenCalledOnce()

    sseController.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n'))
    sseController.close()
    await consuming
    rejectCancel(new Error('late cancellation failure'))
    await Promise.resolve()

    expect(options.setStatus).not.toHaveBeenCalledWith({
      kind: 'text', label: i18n.global.t('chatUi.cancelFailed'),
    })
  })

  it('旧 SSE 的迟到 session_id 不会让停止按钮取消到新会话', async () => {
    const sessionId = ref<number | null>(42)
    const options = createOptions([], sessionId)
    const stream = useChatStream(options)
    const cancel = vi.spyOn(agentApi, 'cancelSession').mockResolvedValue({} as never)
    let notifyToolCallStarted!: () => void
    let releaseToolCall!: () => void
    let notifyOldSessionIdProcessed!: () => void
    const toolCallStarted = new Promise<void>(resolve => { notifyToolCallStarted = resolve })
    const oldSessionIdProcessed = new Promise<void>(resolve => { notifyOldSessionIdProcessed = resolve })
    options.syncResumedHistory = vi.fn(() => new Promise<void>(resolve => {
      releaseToolCall = resolve
      notifyToolCallStarted()
    }))
    options.fetchSessions = vi.fn(async () => { notifyOldSessionIdProcessed() })
    const streamControllers: ReadableStreamDefaultController<Uint8Array>[] = []
    const bodies = [0, 1].map(() => new ReadableStream<Uint8Array>({
      start(controller) { streamControllers.push(controller) },
    }))
    let fetchCount = 0
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bodies[fetchCount++])))

    const oldRun = stream.resumeStream(42)
    const oldController = stream.abortCtrl.value
    streamControllers[0].enqueue(new TextEncoder().encode(
      'data: {"type":"display_event","item":{"eventId":"old-event","kind":"tool","runId":"old-run","roundId":"r1","timelineOrder":1,"createdAt":"2026-01-01T01:00:00Z"},"run_id":"old-run","tool_call_id":"old-call","name":"shell","status":"running"}\n\n'
      + 'data: {"type":"session_id","session_id":42}\n\n',
    ))
    await toolCallStarted
    sessionId.value = 84
    oldController?.abort()
    stream.abortCtrl.value = null
    stream.streaming.value = false
    const newRun = stream.resumeStream(84)
    const currentController = stream.abortCtrl.value
    releaseToolCall()
    await oldSessionIdProcessed
    stream.stopStreaming()

    expect(stream.abortCtrl.value).toBe(currentController)
    expect(cancel).toHaveBeenCalledWith('84')
    expect(cancel).toHaveBeenCalledTimes(1)

    streamControllers[0].close()
    streamControllers[1].enqueue(new TextEncoder().encode('data: {"type":"done","cancelled":true}\n\n'))
    streamControllers[1].close()
    await Promise.all([oldRun, newRun])
  })

  it('旧发送流收尾时不会清理同一视图中已经接管的新流状态', async () => {
    const options = createOptions([])
    const stream = useChatStream(options)
    vi.spyOn(trackApi, 'track').mockResolvedValue({} as never)
    let notifyFetchStarted!: () => void
    const fetchStarted = new Promise<void>(resolve => { notifyFetchStarted = resolve })
    let sseController!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
      start(controller) { sseController = controller },
    })
    vi.stubGlobal('fetch', vi.fn(async () => {
      notifyFetchStarted()
      return new Response(body)
    }))

    options.inputText.value = '旧流任务'
    const oldSend = stream.send()
    await fetchStarted
    const newController = new AbortController()
    stream.abortCtrl.value = newController
    stream.streaming.value = true

    sseController.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n'))
    sseController.close()
    await oldSend

    expect(stream.abortCtrl.value).toBe(newController)
    expect(stream.streaming.value).toBe(true)
  })
})
