// @vitest-environment jsdom
import { backgroundRequest, provideShellTasks, shellTasks } from '@/components/common/gugu-chat/messages/tools/background'
import BackgroundTasks from '@/components/common/gugu-chat/messages/tools/BackgroundTasks.vue'
import { expect, it, vi } from 'vitest'
import { encodeFileReferenceId } from '@gugu/core/file-reference'
import { createApp, h, nextTick, reactive, ref } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter, routerKey } from 'vue-router'
import { i18n } from '@/i18n'
import { pathFileAccessKey } from '@/services/pathFileAccess'
import { pathFilesApi } from '@/services/api'
import { desktopPathFileAccess } from '@desktop/files/pathFileAccess'
import { localizedToolStatusLabel } from '@/components/common/gugu-chat/messages/messageDisplay'
import GuguChatToolActivity from '@/components/common/gugu-chat/messages/tools/GuguChatToolActivity.vue'
import GuguChatSubagentStatus from '@/components/common/gugu-chat/messages/tools/GuguChatSubagentStatus.vue'
import GuguChatToolBubble from '@/components/common/gugu-chat/messages/tools/GuguChatToolBubble.vue'
import GuguChatMessageList from '@/components/common/gugu-chat/messages/GuguChatMessageList.vue'
import GuguChatGeneratedImage from '@/components/common/gugu-chat/messages/GuguChatGeneratedImage.vue'
import { queueGeneratedImageMotion } from '@/components/common/gugu-chat/messages/generatedImageMotion'
import { mapSessionMessageDelta } from '@/components/common/gugu-chat/sessions/sessionMessageSync'
import { chatAttachmentImageKey, chatSubagentSnapshotKey, chatToolDetailsKey } from '@/components/common/gugu-chat/messages/chatPresentationAccess'
import { formatToolDuration, imageGenerationCallKey, projectChatRows, toolGroupElapsedMs, toolActivityLabel, toolHasNoMatches } from '@/components/common/gugu-chat/messages/tools/toolActivity'
import type { ChatMessage } from '@/components/common/gugu-chat/chatTypes'

function message(id: number, role: string, extra: Partial<ChatMessage> = {}): ChatMessage {
  return { id, role, text: '', time: '', ...extra }
}

it('暂缓的 Shell 在标题和详情都显示本地化状态，不误报成功', () => {
  const msg = message(1, 'tool', { toolName: 'shell', toolStatus: 'deferred', toolResult: { status: 'deferred' } })
  const host = document.createElement('div')
  const app = createApp({ render: () => h(GuguChatToolBubble, { msg, sessionId: 1, expanded: true }) })
  app.use(i18n).mount(host)
  try {
    const label = i18n.global.t('chatUi.toolDeferred')
    expect(host.textContent?.split(label)).toHaveLength(3)
    expect(host.textContent).not.toMatch(/chatUi\.|成功/)
  } finally { app.unmount() }
})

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

it('展开工具组时，每张生图状态卡紧随对应调用，折叠时保留卡片和原顺序', async () => {
  const host = document.createElement('div')
  const expanded = ref(true)
  const tools = [
    message(1, 'tool', { toolName: 'generate_image', toolStatus: 'error' }),
    message(2, 'tool', { toolName: 'search_tools', toolStatus: 'success' }),
    message(3, 'tool', { toolName: 'generate_image', toolStatus: 'running' }),
    message(4, 'tool', { toolName: 'search_tools', toolStatus: 'success' }),
    message(5, 'tool', { toolName: 'generate_image', toolStatus: 'unknown' }),
  ]
  const app = createApp({ render: () => h(GuguChatToolActivity, {
    tools, expanded: expanded.value, expandedTools: new Set<string>(), sessionId: 10, awaitingReply: false,
  }) })
  app.use(i18n).mount(host)
  try {
    const ordered = () => Array.from(host.querySelectorAll('.tool-event-head, .image-generation-status'),
      element => element.getAttribute('data-state') ?? 'tool')
    const cards = () => Array.from(host.querySelectorAll('.image-generation-status'))
    const initialCards = cards()
    expect(ordered()).toEqual(['tool', 'failed', 'tool', 'tool', 'running', 'tool', 'tool', 'unknown'])
    expanded.value = false
    await vi.waitFor(() => expect(ordered()).toEqual(['failed', 'running', 'unknown']))
    expect(cards()).toEqual(initialCards)
    expanded.value = true
    await nextTick()
    expect(ordered()).toEqual(['tool', 'failed', 'tool', 'tool', 'running', 'tool', 'tool', 'unknown'])
  } finally { app.unmount() }
})

it('生图成功事件先到时保持同一个渐变占位，匹配的附件到达后再交接', async () => {
  const tool = message(1, 'tool', {
    toolName: 'generate_image', toolStatus: 'running', toolCallId: 'image-call', runId: 'r', roundId: 'first',
    _replayedTool: false,
  })
  const files = [{ attach_id: 'synthetic-image', name: 'image.png', ext: 'png', img_width: 1536, img_height: 2048 }]
  const event = { kind: 'assistant', eventId: 'result', generatedImageToolCallId: 'image-call',
    runId: 'r', roundId: 'first', createdAt: '2026-01-01T00:00:00Z', files }
  const messages = ref([tool])
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, {
      tools: [messages.value[0]!], expanded: false, expandedTools: new Set<string>(), sessionId: 10, awaitingReply: true,
      imageResultKeys: projectChatRows(messages.value).imageResultKeys,
    }),
  })
  app.use(i18n).mount(host)
  try {
    const placeholder = host.querySelector('[data-state="running"]')
    expect(placeholder).not.toBeNull()
    messages.value[0]!.toolStatus = 'success'
    await nextTick()
    expect(host.querySelector('[data-state="running"]')).toBe(placeholder)
    messages.value.push(...mapSessionMessageDelta({ timelineEvents: [{ ...event, eventId: 'other', roundId: 'second' }] }, () => 2, role => ({ role })))
    await nextTick()
    expect(host.querySelector('[data-state="running"]')).toBe(placeholder)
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

it('实时成图从生成画幅过渡到实际尺寸，重新挂载后不重播', async () => {
  const host = document.createElement('div')
  const file = { attach_id: 'live-image', _thumbUrl: '/live-test.png', img_width: 1536, img_height: 1024 }
  const visible = ref(true)
  queueGeneratedImageMotion([file])
  const app = createApp({ render: () => visible.value && h(GuguChatGeneratedImage, { file, initialAspectRatio: 1 }) })
  app.use(i18n).mount(host)
  try {
    const frame = host.querySelector('button')!
    expect(frame.style.getPropertyValue('--generated-image-ratio')).toBe('1')
    expect(frame.querySelector('[data-state="running"]')).not.toBeNull()
    const image = frame.querySelector('img')!
    Object.defineProperties(image, { naturalWidth: { value: 1536 }, naturalHeight: { value: 1024 } })
    image.dispatchEvent(new Event('load'))
    await nextTick()
    expect(frame.style.getPropertyValue('--generated-image-ratio')).toBe('1.5')
    expect(frame.querySelector('.generated-image-cover-leave-active')).not.toBeNull()
    visible.value = false
    await nextTick()
    visible.value = true
    await nextTick()
    expect(host.querySelector('button')?.style.getPropertyValue('--generated-image-ratio')).toBe('1.5')
    expect(host.querySelector('[data-state="running"]')).toBeNull()
  } finally { app.unmount() }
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

it.each(['web', 'desktop'] as const)('生成图片在 %s 复用文件右键菜单并定位下载目录', async hostType => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const relativePath = `download/生成图片-${hostType}.png`
  const filePath = `/personal/${relativePath}`
  const id = encodeFileReferenceId({ directoryId: 'personal', relativePath })
  const reference = vi.fn(async () => ({ type: 'file' as const, id, label: '生成图片' }))
  const resolveLibraryLink = vi.fn(async () => ({ kind: 'file' as const, id }))
  const router = createRouter({ history: createMemoryHistory(), routes: ['/', '/files'].map(path => ({ path, component: { render: () => null } })) })
  await router.push('/')
  const open = vi.fn()
  const app = createApp({ render: () => h(GuguChatMessageList, {
    messages: [message(1, 'ai', { generatedImageToolCallId: 'test',
      files: [{ file_path: filePath, name: '生成图片', ext: 'png' }] })],
    sessionId: 1, isGroupSession: false, interactionAnswerMode: 'composer', copiedId: null,
    voicePlayingId: null, voiceBars: [], expanded: true, resizing: false, streaming: false,
    statusKind: 'hide', statusTyped: '', sessionSettling: false, onOpenFile: open,
  }) })
  app.provide(pathFileAccessKey, hostType === 'desktop'
    ? { ...desktopPathFileAccess, resolveLibraryLink } : { ...pathFilesApi, reference })
  const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600)
  const fetchImage = vi.fn(async (_url: string) => new Response('synthetic'))
  vi.stubGlobal('fetch', fetchImage)
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:generated-preview'
  })
  try {
    app.use(router).use(createPinia()).use(i18n).mount(container)
    const image = await vi.waitFor(() => {
      const element = container.querySelector('.generated-chat-image img')
      expect(element).not.toBeNull()
      return element!
    })
    await vi.waitFor(() => expect(image.getAttribute('src')).toBe('blob:generated-preview'))
    const imageUrl = fetchImage.mock.calls[0]![0]
    const url = new URL(imageUrl, 'https://synthetic.test')
    expect(url.pathname.endsWith(hostType === 'desktop' ? '/__local-files/content' : '/files/by-path/content')).toBe(true)
    expect(url.searchParams.get('path')).toBe(hostType === 'desktop' ? relativePath : filePath)
    image.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await nextTick()
    const item = (key: string) => [...document.querySelectorAll<HTMLButtonElement>('.popup-menu-item')]
      .find(button => button.textContent?.includes(i18n.global.t(key)))
    item('filesUi.openFile')!.click()
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ file_path: filePath }))
    image.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
    await nextTick()
    item('filesUi.revealPreviewFolder')!.click()
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/files'))
    if (hostType === 'desktop') expect(resolveLibraryLink).toHaveBeenCalledWith(filePath)
    else expect(reference).toHaveBeenCalledWith({ directoryId: 'personal', relativePath })
  } finally {
    app.unmount()
    height.mockRestore()
    vi.unstubAllGlobals()
    container.remove()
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

it('每次生图结束当前工具组，失败后后续调用独立成组且耗时只计算本组', () => {
  const runId = 'image-run'
  const marker = { runId, _createdAt: '2026-11-22T00:00:00Z' }
  const user = message(1, 'user', marker)
  const tools = [
    message(2, 'tool', { runId, toolName: 'search_tools' }),
    message(3, 'tool', { runId, toolName: 'generate_image', toolStatus: 'error' }),
    message(4, 'tool', { runId, toolName: 'manage_mcp_servers' }),
    message(5, 'tool', { runId, toolName: 'generate_image', toolStatus: 'unknown' }),
    message(6, 'tool', { runId, toolName: 'search_tools', toolDurationMs: 120 }),
  ]
  const previous = projectChatRows([user, ...tools.slice(0, 4)])
  expect(previous.openGroupIndex).toBe(2)
  const active = projectChatRows([user, ...tools])
  expect(active.openGroupIndex).toBe(3)
  expect(active.rowIndexByMessageIndex).toEqual([0, 1, 1, 2, 2, 3])
  const completed = projectChatRows([user, ...tools, message(7, 'ai', { runId, text: '完成', _updatedAt: '2026-11-22T00:00:09Z' })])
  const groups = completed.rows.filter(row => row.tools)
  expect(groups.map(row => row.tools?.map(tool => tool.id))).toEqual([[2, 3], [4, 5], [6]])
  expect(groups.map(row => row.elapsedMs ?? toolGroupElapsedMs(row.tools!))).toEqual([undefined, undefined, 120])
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
    const groupLabel = i18n.global.t('chatUi.toolActivityParallel')
    expect(host.textContent).toContain(groupLabel)
    tools[0]!.toolStatus = 'success'
    await nextTick()
    expect(host.textContent).toContain(groupLabel)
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

it('并行工具陆续完成时始终保留同一个组摘要，下一批串行工具恢复显示名称', async () => {
  vi.useFakeTimers()
  const tools = reactive([message(1, 'tool', { toolLabel: '检索甲', toolStatus: 'running' })])
  const host = document.createElement('div')
  const app = createApp({
    render: () => h(GuguChatToolActivity, { tools, expanded: false, expandedTools: new Set<string>(),
      sessionId: 10, awaitingReply: true }),
  }).use(i18n)
  app.mount(host)
  const label = () => host.querySelector('.activity-label')
  try {
    await vi.advanceTimersByTimeAsync(100)
    for (const [id, toolLabel] of [[2, '检索乙'], [3, '检索丙'], [4, '检索丁']] as const) {
      tools.push(message(id, 'tool', { toolLabel, toolStatus: 'running' }))
      await nextTick()
    }
    const summary = label()
    expect(summary?.textContent).toBe(i18n.global.t('chatUi.toolActivityParallel'))
    for (const index of [1, 0, 2]) {
      tools[index]!.toolStatus = 'success'
      await nextTick()
      await vi.advanceTimersByTimeAsync(1200)
      expect(label()).toBe(summary)
      expect(label()?.textContent).toBe(i18n.global.t('chatUi.toolActivityParallel'))
    }
    // 最后一项完成与下一次调用可以在同一次渲染更新中到达。
    tools[3]!.toolStatus = 'success'
    tools.push(message(5, 'tool', { toolLabel: '后续串行', toolStatus: 'running' }))
    await nextTick()
    await vi.advanceTimersByTimeAsync(1200)
    expect(label()?.textContent).toBe(i18n.global.t('chatUi.toolActivityRunning', { tool: '后续串行' }))
  } finally {
    app.unmount()
    vi.useRealTimers()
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

it('工具详情收起时仍可折叠和点击已查看图片，实时附件与历史引用按调用顺序展示', async () => {
  const image = { mime: 'image/png', width: 120, height: 60 }
  const attach_id = 'a'.repeat(32)
  const tools = [
    message(1, 'tool', { toolName: 'view_media', toolStatus: 'success', toolInput: { attach_id }, toolResult: JSON.stringify(image) }),
    message(2, 'tool', { toolName: 'view_media', toolStatus: 'error', toolInput: { attach_id }, toolResult: image }),
    message(3, 'tool', { toolName: 'view_media', toolStatus: 'success', toolInput: { attach_id }, toolResult: { mime: 'audio/wav' } }),
    ...mapSessionMessageDelta({ timelineEvents: [{
      kind: 'tool', eventId: 'view-4', toolName: 'view_media', toolStatus: 'success',
      viewedImage: { reference: 'drop-test', ext: 'png', mime: 'image/png' },
    }] }, () => 4, role => ({ role })),
  ]
  tools.push(message(5, 'tool', {
    toolName: 'view_media', toolStatus: 'success',
    toolInput: { path: '/tmp/synthetic.png' }, toolResult: { mime: 'image/png', width: 1440, height: 900 },
  }))
  const host = document.createElement('div')
  const onOpenFile = vi.fn(), onReferenceClick = vi.fn()
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} })
  const app = createApp({ render: () => h(GuguChatToolActivity, {
    tools, expanded: false, expandedTools: new Set<string>(), sessionId: 10, awaitingReply: false,
    onOpenFile, onReferenceClick,
  }) })
  app.provide(pathFileAccessKey, desktopPathFileAccess)
  try {
    app.use(i18n).mount(host)
    const summary = host.querySelector<HTMLButtonElement>('.viewed-summary')!
    expect(summary.textContent).toContain(i18n.global.t('chatUi.viewedImages', { count: 3 }))
    const metadata = host.querySelector('.viewed-image-info')
    expect(metadata?.textContent).toContain('PNG · 1440 × 900')
    expect(metadata?.querySelector('button, img')).toBeNull()
    expect(host.textContent).not.toContain('/tmp/synthetic.png')
    const thumbnails = () => host.querySelectorAll('img')
    expect(thumbnails()).toHaveLength(2)
    thumbnails()[0]!.click()
    expect(onOpenFile).toHaveBeenCalledWith(expect.objectContaining({ attach_id, img_width: 120, ext: 'png' }))
    expect(thumbnails()[1]!.getAttribute('src')).toContain('reference=drop-test')
    thumbnails()[1]!.dispatchEvent(new Event('error'))
    await nextTick()
    expect(thumbnails()).toHaveLength(1)
    host.querySelector<HTMLButtonElement>('button[title="' + i18n.global.t('viewerUi.imageLoadFailed') + '"]')!.click()
    expect(onReferenceClick).toHaveBeenCalledWith(expect.objectContaining({ id: 'drop-test', type: 'file' }))
    summary.click()
    await nextTick()
    expect(summary.getAttribute('aria-expanded')).toBe('false')
    await vi.waitFor(() => expect(thumbnails()).toHaveLength(0))
    summary.click()
    await nextTick()
    expect(thumbnails()).toHaveLength(2)
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
})

it('后台任务仅在运行时显示入口，完成后在原工具行回看对应运行的输出', async () => {
  const tool = message(1, 'tool', { toolName: 'shell', runId: 'run', toolCallId: 'same', toolStatus: 'success',
    toolInput: { command: 'echo test', background: true }, toolResult: { task_id: 'run', status: 'running' } })
  const items = ref(['old', 'run'].map(run_id => ({
    run_id, tool_call_id: 'same', task_id: run_id, description: '构建' + run_id,
    status: 'running', progress: null, elapsed_ms: 12000, truncated: false, sampling_limited: false, exit_code: null,
  })))
  const request = vi.fn(async (_id: number, query: Record<string, unknown>) => query.offset === 0
    ? { content: '/workspace/', has_more: true, next_offset: 11 }
    : { content: 'reports/示例.txt', has_more: false })
  const host = document.createElement('div')
  const expanded = ref(false)
  const app = createApp({ render: () => [
    h(BackgroundTasks, { sessionId: 10, confirmStop: async () => false }),
    h(GuguChatToolBubble, { msg: tool, sessionId: 10, expanded: expanded.value,
      'onUpdate:expanded': value => { expanded.value = value } }),
  ] })
  app.provide(shellTasks, { items, elapsed: row => row.elapsed_ms, request, refresh: vi.fn() })
  app.use(i18n).use(createPinia()).mount(host)
  try {
    expect(host.querySelector('button')!.textContent?.trim()).toBe('')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toContain('构建run')
    expect(host.textContent).toContain('构建old')
    items.value[0]!.status = 'cancelled'
    await nextTick()
    expect(host.textContent).not.toContain('构建old')
    expect(host.textContent).toContain('构建run')
    expanded.value = true
    await nextTick()
    expect(host.querySelector('pre')?.textContent).toContain('echo test')
    expect(host.textContent).not.toContain(i18n.global.t('chatUi.result'))
    expect(request).not.toHaveBeenCalled()
    items.value[1]!.status = 'interrupted'
    await nextTick()
    expect(host.querySelectorAll('button')).toHaveLength(1)
    expect(host.textContent).toContain(i18n.global.t('bg.interrupted'))
    await vi.waitFor(() => expect(host.querySelectorAll('pre')[1]?.textContent).toBe('/workspace/reports/示例.txt'))
    expect(host.textContent).toContain(i18n.global.t('bg.reason_interrupted'))
    // 同会话其他任务轮询会整体替换列表，已完成的输出不能被清空重拉。
    items.value = items.value.map(row => ({ ...row }))
    await nextTick()
    expect(host.querySelectorAll('pre')[1]?.textContent).toBe('/workspace/reports/示例.txt')
    expect(request).toHaveBeenCalledTimes(2)
    expect(request).toHaveBeenLastCalledWith(10, expect.objectContaining({ action: 'logs', task_id: 'run', offset: 11 }))
  } finally { app.unmount() }
})

it('展开历史 Shell 时等末页到齐再展示详情，收起后丢弃迟到的输出', async () => {
  const tool = message(1, 'tool', { toolName: 'shell', runId: 'run', toolCallId: 'same', toolStatus: 'success',
    toolInput: { command: 'echo test', background: true }, toolResult: { task_id: 'run', status: 'running' } })
  const items = ref(['run'].map(run_id => ({
    run_id, tool_call_id: 'same', task_id: run_id, description: '构建' + run_id,
    status: 'succeeded', progress: null, elapsed_ms: 12000, truncated: false, sampling_limited: false, exit_code: null,
  })))
  const pending: Array<(page: unknown) => void> = []
  const request = vi.fn(async (_id: number, query: Record<string, unknown>) => query.offset === 0
    ? { content: '首行', has_more: true, next_offset: 2 }
    : new Promise(resolve => pending.push(resolve)))
  const host = document.createElement('div')
  const expanded = ref(false)
  const app = createApp({ render: () => h(GuguChatToolBubble, {
    msg: tool, sessionId: 10, expanded: expanded.value, 'onUpdate:expanded': value => { expanded.value = value },
  }) })
  app.provide(shellTasks, { items, elapsed: row => row.elapsed_ms, request, refresh: vi.fn() })
  app.use(i18n).use(createPinia()).mount(host)
  try {
    const toggle = () => host.querySelector('button')!.click()
    toggle()
    await vi.waitFor(() => expect(pending).toHaveLength(1))
    expect(host.querySelector('pre')).toBeNull()
    toggle()
    await nextTick()
    toggle()
    await vi.waitFor(() => expect(pending).toHaveLength(2))
    pending[0]!({ content: '过期输出' })
    await nextTick()
    expect(host.querySelector('pre')).toBeNull()
    pending[1]!({ content: '末行' })
    await vi.waitFor(() => expect(host.querySelectorAll('pre')).toHaveLength(2))
    expect(host.querySelectorAll('pre')[1]?.textContent).toBe('首行末行')
  } finally { app.unmount() }
})

it('空闲会话首次加载任务失败后退避重试，卸载后停止轮询', async () => {
  vi.useFakeTimers()
  const request = vi.fn().mockRejectedValueOnce(new Error('合成断线')).mockResolvedValue({
    items: [{ task_id: 'active', status: 'running' }],
  })
  const host = document.createElement('div')
  const app = createApp({
    setup() {
      provideShellTasks({ sessionId: 1, streaming: false, messages: [] })
      return () => h(BackgroundTasks, { sessionId: 1, confirmStop: async () => false })
    },
  })
  app.provide(backgroundRequest, request)
  try {
    app.use(i18n).use(createPinia()).mount(host)
    await vi.advanceTimersByTimeAsync(1050)
    expect(request).toHaveBeenCalledTimes(2)
    expect(host.querySelector('button')).not.toBeNull()
    app.unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(request).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})
