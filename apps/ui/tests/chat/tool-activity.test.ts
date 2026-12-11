// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { i18n } from '@/i18n'
import { localizedToolStatusLabel } from '@/components/common/gugu-chat/messages/messageDisplay'
import GuguChatToolActivity from '@/components/common/gugu-chat/messages/tools/GuguChatToolActivity.vue'
import GuguChatSubagentStatus from '@/components/common/gugu-chat/messages/tools/GuguChatSubagentStatus.vue'
import GuguChatToolBubble from '@/components/common/gugu-chat/messages/tools/GuguChatToolBubble.vue'
import GuguChatMessageList from '@/components/common/gugu-chat/messages/GuguChatMessageList.vue'
import GuguChatGeneratedImage from '@/components/common/gugu-chat/messages/GuguChatGeneratedImage.vue'
import { mapSessionMessageDelta } from '@/components/common/gugu-chat/sessions/sessionMessageSync'
import { chatAttachmentImageKey, chatSubagentSnapshotKey, chatToolDetailsKey } from '@/components/common/gugu-chat/conversation/chatPresentationAccess'
import { formatToolDuration, imageGenerationCallKey, projectChatRows, toolGroupElapsedMs, toolActivityLabel, toolHasNoMatches } from '@/components/common/gugu-chat/messages/tools/toolActivity'
import type { ChatMessage } from '@/components/common/gugu-chat/chatTypes'

function message(id: number, role: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, text: '', time: '', ...extra }
}

it('生图占位层在折叠的工具组中仍可见，成功后移除，失败后保留', async () => {
  const tools = reactive([message(1, 'tool', {
    toolName: 'generate_image', toolStatus: 'waiting', toolInput: { size: '1536x2048' },
  })])
  const tool = tools[0]!
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, {
      tools, expanded: false, expandedTools: new Set<string>(), sessionId: 10, awaitingReply: false,
    }),
  })
  app.use(i18n).mount(host)
  try {
    const card = () => host.querySelector<HTMLElement>('.image-generation-status')
    const assertState = (state: string) => {
      expect(card()?.textContent).toContain(i18n.global.t(`chatUi.imageGeneration.${state}`))
      expect(card()?.querySelector('.image-generation-status__track')).toBeNull()
      expect(host.querySelector('.activity-details')).toBeNull()
    }
    assertState('waiting')
    tool.toolStatus = 'running'
    await nextTick()
    assertState('running')
    expect(card()?.style.getPropertyValue('--image-status-ratio')).toBe('0.75')
    expect(card()?.querySelector('.image-generation-status__veil')).not.toBeNull()
    tool.toolStatus = 'success'
    await nextTick()
    expect(card()).toBeNull()
    tool.imageGenerationOutcome = 'partial'
    await nextTick()
    assertState('partial')
    tool.toolStatus = 'error'
    tool.imageGenerationOutcome = undefined
    await nextTick()
    assertState('failed')
    tool.toolResult = '{"status":"unknown"}'
    await nextTick()
    assertState('unknown')
  } finally {
    app.unmount()
  }
})

it('生图成功事件先到时保留占位，只有匹配的附件消息到达才交接', async () => {
  const tool = message(1, 'tool', {
    toolName: 'generate_image', toolStatus: 'success', toolCallId: 'image-call', runId: 'r', roundId: 'first',
    _replayedTool: false,
  })
  const files = [{ attach_id: 'synthetic-image', name: 'image.png', ext: 'png', img_width: 1536, img_height: 2048 }]
  const event = { kind: 'assistant', eventId: 'result', generatedImageToolCallId: 'image-call',
    runId: 'r', roundId: 'first', createdAt: '2026-01-01T00:00:00Z', files }
  const messages = ref([tool])
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, {
      tools: [tool], expanded: false, expandedTools: new Set<string>(), sessionId: 10, awaitingReply: true,
      imageResultKeys: projectChatRows(messages.value).imageResultKeys,
    }),
  })
  app.use(i18n).mount(host)
  try {
    expect(host.querySelector('[data-state="loading"]')).not.toBeNull()
    messages.value.push(...mapSessionMessageDelta({ timelineEvents: [{ ...event, eventId: 'other', roundId: 'second' }] }, () => 2, role => ({ role })))
    await nextTick()
    expect(host.querySelector('[data-state="loading"]')).not.toBeNull()
    messages.value.push(...mapSessionMessageDelta({ timelineEvents: [event] }, () => 3, role => ({ role })))
    await nextTick()
    expect(projectChatRows(messages.value).imageResultKeys.has(imageGenerationCallKey(tool, tool.toolCallId)!)).toBe(true)
    expect(host.querySelector('.image-generation-status')).toBeNull()
  } finally {
    app.unmount()
  }
})

it('未指定比例时成图先保留正方形覆盖层，加载后调整到目标画幅', async () => {
  const host = document.createElement('div')
  const file = { attach_id: 'synthetic-image', _thumbUrl: '/test-image.png' }
  const app = createApp({ render: () => h(GuguChatGeneratedImage, { file }) })
  app.use(i18n).mount(host)
  try {
    const frame = host.querySelector('button')!
    expect(frame.style.getPropertyValue('--generated-image-ratio')).toBe('1')
    expect(frame.querySelector('[data-state="loading"]')).not.toBeNull()
    const image = frame.querySelector('img')!
    Object.defineProperties(image, { naturalWidth: { value: 1536 }, naturalHeight: { value: 2048 } })
    image.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(frame.querySelector('.image-generation-status')).toBeNull())
    expect(frame.style.getPropertyValue('--generated-image-ratio')).toBe('0.75')
    expect(frame.contains(image)).toBe(true)
  } finally {
    app.unmount()
  }
})

it('冷启动和虚拟行重新挂载时直接加载成图，保持已知画幅和完成态', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  class ImageURL extends URL {
    static createObjectURL = vi.fn(() => 'blob:restored-image')
    static revokeObjectURL = vi.fn()
  }
  vi.stubGlobal('URL', ImageURL)
  const host = document.createElement('div')
  const attachments = vi.fn(async () => new Blob(['synthetic'], { type: 'image/png' }))
  const visible = ref(true)
  const app = createApp({ render: () => visible.value && h(GuguChatGeneratedImage, {
    file: { attach_id: 'restored-image', img_width: 1536, img_height: 1024 },
  }) })
  app.provide(chatAttachmentImageKey, attachments).use(i18n).mount(host)
  try {
    for (let mounts = 1; mounts <= 2; mounts++) {
      const frame = host.querySelector('button')!
      expect(frame.style.getPropertyValue('--generated-image-ratio')).toBe('1.5')
      expect(frame.querySelector('[data-state="running"]')).toBeNull()
      const image = frame.querySelector('img')!
      await vi.waitFor(() => expect(image.getAttribute('src')).toBe('blob:restored-image'))
      expect(attachments).toHaveBeenCalledTimes(mounts)
      Object.defineProperties(image, { naturalWidth: { value: 1536 }, naturalHeight: { value: 1024 } })
      image.dispatchEvent(new Event('load'))
      await nextTick()
      expect(frame.querySelector('.image-generation-status')).toBeNull()
      if (mounts === 2) break
      visible.value = false
      await nextTick()
      expect(ImageURL.revokeObjectURL).toHaveBeenCalledWith('blob:restored-image')
      visible.value = true
      await nextTick()
    }
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})

it('续轮余额不足提示跟在工具和已输出的正文之后，仅展示一次', () => {
  const runId = 'credit-run'
  const runOutcome = { status: 'failed', runId, errorCode: 'insufficient_credits' } as const
  const messages = [
    message(1, 'user', { runId, runOutcome }),
    message(2, 'tool', { runId, toolStatus: 'success' }),
    message(3, 'ai', { runId, text: '已生成的正文' }),
    message(4, 'ai', { runId, runOutcome }),
    message(5, 'user', { runId: 'next-run' }),
  ]
  const { rows, openGroupIndex } = projectChatRows(messages)
  expect(rows.map(({ msg }) => msg.id)).toEqual([1, 2, 3, -1, 5])
  expect(rows.filter(({ msg }) => msg.runOutcome).map(({ msg }) => msg.runOutcome)).toEqual([runOutcome])
  expect(openGroupIndex).toBeUndefined()
  expect(projectChatRows(messages.slice(1)).rows.filter(({ msg }) => msg.runOutcome)).toHaveLength(1)
})

it('确认卡与助手正文按时序切开活动组，相邻工具仍合并', () => {
  const messages = [message(1, 'user'), message(2, 'tool'), message(3, 'interaction'),
    message(4, 'tool'), message(5, 'tool'), message(6, 'interaction'),
    message(7, 'tool'), message(8, 'ai', { text: '正文' }), message(9, 'tool')]
  const result = projectChatRows(messages)
  expect(result.rows.map(({ msg, tools }) => tools?.map(tool => tool.id) ?? msg.id)).toEqual([1, [2], 3, [4, 5], 6, [7], 8, [9]])
  expect(result.rowIndexByMessageIndex).toEqual([0, 1, 2, 3, 3, 4, 5, 6, 7])
  expect(result.openGroupIndex).toBe(7)
  expect(projectChatRows([...messages, message(10, 'ai', { streaming: true })]).openGroupIndex).toBe(7)
  expect(projectChatRows([...messages, message(10, 'ai', { text: '下一段' })]).openGroupIndex).toBeUndefined()
  expect(projectChatRows([message(1, 'tool', { runId: 'a' }), message(2, 'tool', { runId: 'b' })]).rows).toHaveLength(2)
})

it('工具前的空白助手占位不产生气泡，链接按钮和后续正文仍显示', () => {
  const projection = projectChatRows([
    message(1, 'ai', { text: '\n  ' }), message(2, 'tool'),
    message(3, 'ai', { text: '\n', streaming: false }), message(4, 'tool'),
    message(5, 'ai', { linkButtons: { message: '', buttons: [{ id: 'link', label: '链接', url: 'https://example.com' }] } }),
    message(6, 'ai', { text: '正文' }),
  ])
  expect(projection.rows.map(row => row.msg.id)).toEqual([2, 5, 6])
  expect(projection.rows[0]?.tools?.map(tool => tool.id)).toEqual([2, 4])
})

it('工具活动只在展开详情中显示单项失败状态', async () => {
  const tools = [message(1, 'tool', { toolLabel: '检索甲', toolStatus: 'error' })]
  const expanded = ref(false)
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, { tools, expanded: expanded.value, expandedTools: new Set<string>(),
      sessionId: 10, awaitingReply: false, onToggle: () => { expanded.value = !expanded.value } }),
  })
  app.use(i18n).mount(host)
  try {
    const failed = i18n.global.t('chatUi.toolActivityFailed', { count: 1 })
    const summary = host.querySelector('button')!
    expect(host.textContent).not.toContain(failed)
    summary.click()
    await nextTick()
    expect(summary.textContent).not.toContain(failed)
    expect(host.querySelector('.activity-details')?.textContent).not.toContain(failed)
    expect(host.querySelector('.activity-details')?.textContent).toContain(i18n.global.t('chatUi.toolFailed'))
  } finally {
    app.unmount()
  }
})

it('并行活动共享摘要，逐项按需加载脱敏回执并保留展开状态', async () => {
  const tools = reactive([
    message(1, 'tool', { toolLabel: '检索甲', toolStatus: 'running', toolDurationMs: 400, toolDetailsAvailable: true,
      _toolDetailsSource: { kind: 'timeline', messageId: 10, index: 0 } }),
    message(2, 'tool', { toolLabel: '检索乙', toolStatus: 'running', toolDurationMs: 800 }),
  ])
  const expanded = ref(false)
  const expandedTools = reactive(new Set<string>())
  const readDetails = vi.fn(async () => ({ toolInput: '合成查询', toolResult: '合成结果' }))
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, { tools, expanded: expanded.value, expandedTools,
      sessionId: 10, awaitingReply: false, elapsedMs: 5400, onToggle: () => { expanded.value = !expanded.value },
      onDetail: (id, value) => value ? expandedTools.add(String(id)) : expandedTools.delete(String(id)) }),
  })
  app.use(i18n).provide(chatToolDetailsKey, readDetails).mount(host)
  try {
    await vi.waitFor(() => expect(host.textContent).toContain(i18n.global.t('chatUi.toolActivityParallel', { count: 1 })), { timeout: 2000 })
    expect(host.textContent).toContain('检索甲')
    tools[0]!.toolStatus = 'success'
    await nextTick()
    await vi.waitFor(() => expect(host.textContent).toContain('检索乙'))
    tools[1]!.toolStatus = 'error'
    await nextTick()
    await vi.waitFor(() => expect(host.textContent).toContain(i18n.global.t('chatUi.toolActivityTotal', { count: 2 })))
    expect(host.textContent).not.toContain(i18n.global.t('chatUi.toolActivityFailed', { count: 1 }))
    expect(host.querySelector('[title="' + i18n.global.t('chatUi.toolActivityDuration', { duration: '5s' }) + '"]')?.textContent?.trim()).toBe('5s')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.querySelectorAll('button')).toHaveLength(3)
    expect(readDetails).not.toHaveBeenCalled()
    host.querySelectorAll('button')[1]!.click()
    await vi.waitFor(() => expect(host.textContent).toContain('合成结果'))
    expect(readDetails).toHaveBeenCalledExactlyOnceWith(10, { kind: 'timeline', messageId: 10, index: 0 })
  } finally {
    app.unmount()
  }
})

it('工具之间的短空档不闪状态，长空档显示处理中，确认和结束时停止', async () => {
  vi.useFakeTimers()
  const tools = reactive([message(1, 'tool', { toolLabel: '检索甲', toolStatus: 'running' })])
  const awaitingReply = ref(true)
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, { tools, expanded: false, expandedTools: new Set<string>(),
      sessionId: 10, awaitingReply: awaitingReply.value }),
  })
  app.use(i18n).mount(host)
  const preparing = i18n.global.t('chatUi.toolActivityPreparing')
  try {
    const label = () => host.querySelector('.activity-label')?.textContent
    expect(label()).toBe('')
    await vi.advanceTimersByTimeAsync(32)
    expect(Array.from(label() ?? '')).toHaveLength(1)

    tools[0]!.toolStatus = 'success'
    await nextTick()
    await vi.advanceTimersByTimeAsync(50)
    tools.push(message(2, 'tool', { toolLabel: '检索乙', toolStatus: 'running' }))
    await nextTick()
    expect(label()).not.toContain('检索乙')
    const firstLabel = i18n.global.t('chatUi.toolActivityRunning', { tool: '检索甲' })
    await vi.advanceTimersByTimeAsync(Array.from(firstLabel).length * 32 - 82)
    expect(label()).toContain('检索甲')
    expect(label()).not.toContain(preparing)
    await vi.advanceTimersByTimeAsync(700)
    expect(label()).toContain('检索乙')
    expect(label()).not.toContain(preparing)

    tools[1]!.toolStatus = 'success'
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(host.textContent).toContain(preparing)
    tools.push(message(3, 'tool', { toolStatus: 'waiting' }))
    await nextTick()
    expect(host.textContent).toContain(i18n.global.t('chatUi.toolWaiting'))
    expect(host.textContent).not.toContain(preparing)

    tools[2]!.toolStatus = 'success'
    await nextTick()
    awaitingReply.value = false
    await nextTick()
    await vi.advanceTimersByTimeAsync(300)
    expect(host.textContent).toContain(i18n.global.t('chatUi.toolActivityTotal', { count: 3 }))
    expect(host.textContent).not.toContain(preparing)
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})

it('工具组完成后显示模型响应阶段，退出生成态后恢复工具汇总', async () => {
  vi.useFakeTimers()
  const tools = [message(1, 'tool', { toolStatus: 'success' })]
  const awaitingReply = ref(true)
  const replyStatus = ref(i18n.global.t('chatUi.waitingForModel'))
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, { tools, expanded: false, expandedTools: new Set<string>(),
      sessionId: 10, awaitingReply: awaitingReply.value, replyStatus: replyStatus.value }),
  })
  app.use(i18n).mount(host)
  try {
    await vi.advanceTimersByTimeAsync(300)
    expect(host.textContent).toContain(replyStatus.value)
    expect(host.querySelectorAll('.activity-dots i')).toHaveLength(3)
    replyStatus.value = i18n.global.t('chatUi.modelThinking')
    await nextTick()
    expect(host.textContent).toContain(replyStatus.value)
    expect(host.querySelectorAll('.activity-dots i')).toHaveLength(3)
    awaitingReply.value = false
    await nextTick()
    expect(host.textContent).not.toContain(replyStatus.value)
    expect(host.querySelector('.activity-dots')).toBeNull()
  } finally {
    app.unmount()
    vi.useRealTimers()
  }
})

it('独立的模型等待和思考状态都会显示三点，收到正文后收起', async () => {
  const statusKind = ref('model')
  const statusTyped = ref(i18n.global.t('chatUi.waitingForModel'))
  const messages = ref([message(1, 'user', { text: '测试消息' })])
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatMessageList, {
      messages: messages.value, sessionId: 1, isGroupSession: false, interactionAnswerMode: 'composer',
      copiedId: null, voicePlayingId: null, voiceBars: [], expanded: true, resizing: false, streaming: true,
      statusKind: statusKind.value, statusTyped: statusTyped.value, sessionSettling: false,
    }),
  })
  const router = createRouter({ history: createMemoryHistory(), routes: [] })
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  try {
    app.use(i18n).use(createPinia()).provide(routerKey, router).mount(host)
    await nextTick()
    expect(host.textContent).toContain(statusTyped.value)
    expect(host.querySelectorAll('.chat-generation-status .activity-dots i')).toHaveLength(3)
    statusTyped.value = i18n.global.t('chatUi.modelThinking')
    await nextTick()
    expect(host.textContent).toContain(statusTyped.value)
    expect(host.querySelectorAll('.chat-generation-status .activity-dots i')).toHaveLength(3)
    statusKind.value = ''
    messages.value.push(message(2, 'ai', { text: '测试回复' }))
    await nextTick()
    expect(host.querySelector('.chat-generation-status')).toBeNull()
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})


it('只在最后一个工具组显示同轮消息到回复完成的实际间隔', () => {
  const runId = 'sample-run'
  const user = message(1, 'user', { runId, _createdAt: '2026-11-22T00:00:00Z' })
  const firstTool = message(2, 'tool', { runId, toolDurationMs: 100 })
  const intermediate = message(3, 'ai', { text: '中途回复', runId, _updatedAt: '2026-11-22T00:00:02Z' })
  const secondTool = message(4, 'tool', { runId, toolDurationMs: 300 })
  const final = message(5, 'ai', { runId, _updatedAt: '2026-11-22T00:00:09Z' })
  const series = [user, firstTool, intermediate, secondTool]
  expect(projectChatRows([...series, final]).rows.filter(row => row.tools).map(row => row.elapsedMs))
    .toEqual([undefined, 9000])
  expect(projectChatRows([...series, { ...final, streaming: true }]).rows.some(row => row.elapsedMs !== undefined)).toBe(false)
  expect(projectChatRows([...series.slice(1), final]).rows.some(row => row.elapsedMs !== undefined)).toBe(false)
})


it('工具组耗时采用首开始到末结束的时间跨度', () => {
  const tool = (id: number, start: string, end: string) => message(id, 'tool', {
    _createdAt: `2026-11-22T00:00:${start}Z`, _updatedAt: `2026-11-22T00:00:${end}Z`,
  })
  expect(toolGroupElapsedMs([tool(1, '00', '02'), tool(2, '04', '06')])).toBe(6000)
  expect(toolGroupElapsedMs([tool(1, '00', '04'), tool(2, '01', '03')])).toBe(4000)
  expect(toolGroupElapsedMs([message(1, 'tool', { toolDurationMs: 120 })])).toBe(120)
})


it('历史终端操作使用当前语言的默认名，并区分无匹配结果', () => {
  const tool = message(1, 'tool', { toolName: 'shell', toolStatus: 'error',
    shellActivity: { action: 'search', target: 'package.json', noMatches: true } })
  expect(toolHasNoMatches(tool)).toBe(true)
  expect(toolActivityLabel(tool, (key, values) => i18n.global.t(key, values ?? {}, { locale: 'en-US' }), key => i18n.global.te(key, 'en-US')))
    .toBe('Run terminal operation')
  expect(toolActivityLabel(message(2, 'tool', { toolName: 'view_media' }),
    key => i18n.global.t(key, {}, { locale: 'ja-JP' }), key => i18n.global.te(key, 'ja-JP')))
    .toBe('メディアを表示')
})

it('终端运行状态使用描述，历史调用使用默认名', () => {
  const translated = i18n.global.t('toolNames.shell')
  expect(localizedToolStatusLabel({ name: 'call_tool', input: { tool_name: 'shell', arguments: { command: 'git diff', description: '查看代码差异' } } })).toBe('查看代码差异')
  expect(localizedToolStatusLabel({ name: 'shell', shellDescription: '查看代码差异' })).toBe('查看代码差异')
  expect(localizedToolStatusLabel({ name: 'shell', shellActivity: { action: 'git_diff' } })).toBe(translated)
})

it('折叠的单条终端工具在完成后仍显示操作说明', () => {
  const host = document.createElement('div')
  const tool = message(1, 'tool', { toolName: 'shell', toolStatus: 'success', toolInput: { command: 'git diff', description: '查看代码差异' } })
  const app = createApp({ render: () => h(GuguChatToolActivity, {
    tools: [tool], expanded: false, expandedTools: new Set<string>(), sessionId: 10,
  }) })
  app.use(i18n).mount(host)
  try {
    expect(host.textContent).toContain('查看代码差异')
  } finally {
    app.unmount()
  }
})

it('子 Agent 操作留在普通工具组，输出用群成员消息展示一次', () => {
  const childId = 'a1b2c3d4'
  const result = { childId, status: 'completed', finalMessage: '子任务原文' }
  const { rows, subagentNames } = projectChatRows([
    message(1, 'tool', { runId: 'earlier-parent', toolName: 'agent_message', toolResult: {
      action: 'spawn', run: { childId, agentId: 'builtin:searcher' },
    } }),
    message(2, 'tool', { runId: 'parent', toolName: 'agent_wait', toolResult: result }),
    message(3, 'tool', { runId: 'parent', toolName: 'subagent_result', toolResult: result }),
    message(4, 'ai', { runId: 'parent', text: '主 Agent 回复' }),
  ])
  expect(rows.map(row => row.tools?.map(tool => tool.toolName) ?? row.msg.text))
    .toEqual([['agent_message'], ['agent_wait'], '子任务原文', '主 Agent 回复'])
  for (const tool of [rows[0]!.tools![0]!, rows[1]!.tools![0]!])
    expect(toolActivityLabel(tool, i18n.global.t, i18n.global.te, subagentNames)).toBe(i18n.global.t(`toolNames.${tool.toolName}_target`, { target: 'Searcher' }))
  expect(rows[2]?.msg).toMatchObject({ role: 'member', subagentOutput: true, speakerLabel: 'Searcher' })
})

it('查看活动列表使用唯一的 Agent 名称，混合列表保留通用标题', () => {
  const label = (...agentIds: string[]) => toolActivityLabel(message(1, 'tool', {
    toolName: 'agent_inspect', toolResult: { view: 'list', runs: agentIds.map(agentId => ({ agentId })) },
  }), i18n.global.t, i18n.global.te)
  expect(label('builtin:searcher', 'builtin:searcher'))
    .toBe(i18n.global.t('toolNames.agent_inspect_target', { target: 'Searcher' }))
  expect(label('builtin:searcher', 'builtin:reporter')).toBe(i18n.global.t('toolNames.agent_inspect'))
})

it('子 Agent 的历史回执和实时快照复用主 Agent 的工具名称、状态点和耗时', async () => {
  vi.useFakeTimers()
  const childId = '0123abcd'
  const run = { childId, agentId: 'builtin:searcher', status: 'completed' }
  const toolCalls = [
    { name: 'shell', status: 'success', elapsedMs: 180, shellDescription: '检查合成目录' },
    { name: 'send_file', status: 'error', elapsedMs: 220, toolLabelOverride: '发送合成文件' },
  ]
  const history = message(1, 'tool', { runId: 'parent', toolName: 'agent_inspect',
    toolResult: { run, round: { number: 1, toolCalls: [{ name: 'send_file', status: 'error' }] } } })
  const host = document.createElement('div')
  const app = createApp({ render: () => h('div', [
    h(GuguChatSubagentStatus, { sessionId: 12, messages: [history] }),
    h(GuguChatToolBubble, { msg: message(2, 'tool', {
      toolName: 'call_tool', toolDisplayName: 'shell', shellDescription: '检查合成目录', toolStatus: 'success', toolDurationMs: 180,
    }), sessionId: 12, expanded: false }),
  ]) })
  app.use(i18n)
  const read = vi.fn(async () => ({ run, rounds: [{ number: 1, toolCalls }] }))
  app.provide(chatSubagentSnapshotKey, { read, subscribe: () => () => {} })
  document.body.append(host)
  app.mount(host)
  try {
    host.querySelector<HTMLButtonElement>('.subagent-trigger')!.click()
    await nextTick()
    host.querySelector<HTMLButtonElement>('.subagent-row')!.click()
    await nextTick()
    const rows = () => [...host.querySelectorAll('.subagent-preview .tool-event-head')]
    expect(rows()[0]?.querySelector('.tool-event-label')?.textContent).toBe(i18n.global.t('toolNames.send_item'))
    await vi.advanceTimersByTimeAsync(100)
    await nextTick()
    expect(read).toHaveBeenCalledWith(12, 'parent', childId)
    const main = host.querySelector('.tool-detail-row .tool-event-head')
    for (const selector of ['.tool-event-label', '.tool-event-state', '.tool-event-duration']) {
      expect(rows()[0]?.querySelector(selector)?.textContent).toBe(main?.querySelector(selector)?.textContent)
    }
    expect(rows()[0]?.querySelector('.tool-event-state')?.classList.contains('is-success')).toBe(true)
    expect(rows()[1]?.querySelector('.tool-event-label')?.textContent).toBe('发送合成文件')
  } finally {
    app.unmount()
    host.remove()
    vi.useRealTimers()
  }
})

it.each([
  [262, '262ms'], [6400, '6s'], [59_700, '1m00s'], [60_000, '1m00s'], [213_700, '3m34s'],
  [3_599_700, '1h00m00s'], [3_725_000, '1h02m05s'],
])('工具耗时 %i 毫秒显示为 %s', (elapsed, expected) => {
  expect(formatToolDuration(elapsed)).toBe(expected)
})

it('终端历史摘要使用默认名', () => {
  expect(localizedToolStatusLabel({
    name: 'shell', shellActivity: { action: 'command', target: 'rsync' },
  })).toBe(i18n.global.t('toolNames.shell'))
})

it('多条命令缺少操作说明时使用默认名', () => {
  const tool = message(1, 'tool', { toolName: 'shell', toolInput: { command: 'date; whoami; pwd' } })
  const translate = (key: string, values?: Record<string, string>) => i18n.global.t(key, values ?? {}, { locale: 'en-US' })
  expect(toolActivityLabel(tool, translate, key => i18n.global.te(key, 'en-US'))).toBe('Run terminal operation')
})
