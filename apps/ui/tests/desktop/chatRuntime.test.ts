import { afterEach, expect, it, vi } from 'vitest'
import { createApp, inject } from 'vue'
import { createPinia } from 'pinia'
import { DESKTOP_CHANNELS as c } from '@gugu/core/desktop'
import { allowsDesktopRequest } from '../../../desktop/src/main/chat-runtime'
import { installChatRuntime } from '@desktop/chatRuntime'
import { mindAccessKey } from '@/services/mindAccess'
import { useChatProjectCards } from '@/components/common/gugu-chat/messages/cards/chatProjectCards'
import { useChatNoteCards } from '@/components/common/gugu-chat/messages/cards/chatNoteCards'
import { useChatSkillCards } from '@/components/common/gugu-chat/messages/cards/chatSkillCards'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { EventEmitter } from 'node:events'
import { projectAccessKey } from '@/api/projects'
import { subscribeDesktopAgentRunChanges } from '@desktop/shell/agent-session-transport'
import { downloadDesktopAgentAttachment } from '@desktop/shell/agent-attachment-transport'
import { requestDesktopAgentModel } from '@desktop/account/agent-model-transport'
import { chatCitationSiteKey } from '@/components/common/gugu-chat/conversation/chatPresentationAccess'
import { useChatScheduleCards } from '@/components/common/gugu-chat/messages/cards/chatScheduleCards'
import { i18n } from '@/i18n'

const invoke = vi.fn()
const expose = vi.fn()
const ipc = new EventEmitter()
const desktopRequire = createRequire(resolve(import.meta.dirname, '../../../desktop/package.json'))
vi.doMock(desktopRequire.resolve('electron'), () => ({
  contextBridge: { exposeInMainWorld: expose },
  ipcRenderer: Object.assign(ipc, { invoke, send: vi.fn() }),
  webUtils: {},
}))

afterEach(() => vi.unstubAllGlobals())

it.each(['main', 'chat'] as const)('%s 窗口通过实际预加载桥加载引用、卡片与来源', async mode => {
  await import('../../../desktop/src/preload/index')
  vi.stubGlobal('guguDesktop', expose.mock.calls.find(([key]) => key === 'guguDesktop')![1])
  const denied: string[] = []
  invoke.mockImplementation(async (channel, cmd) => {
    if (!allowsDesktopRequest(mode, channel, cmd)) {
      denied.push(channel)
      throw new Error('请求被拒绝')
    }
    const data: Record<string, unknown> = {
      [c.agentAttachment]: { name: '示例.png', mime: 'image/png', data: new Uint8Array([1, 2]) },
      [c.agentModel]: { items: [], defaultId: 'demo' },
      [c.projectBoard]: { items: [{ id: 3 }], nextOffset: null },
      [c.notes]: [{ id: 1, title: '示例笔记', contentMd: '# 示例笔记' }],
      [c.clients]: [{ id: 2, name: '示例联系人' }],
      [c.projects]: [{ id: 3, name: '示例项目' }],
      [c.calendar]: [{ id: 4, title: '示例日程' }],
      [c.files]: [{ id: 'personal/示例文件.txt', type: 'file', label: '示例文件' }],
      [c.resources]: cmd?.domain === 'citation' ? { name: '示例站点' }
        : { skills: [{ id: 'demo', name: '示例技能' }], nextOffset: null },
      [c.projectDetails]: { id: 3, name: '示例项目', stages: [], status: 'active' },
      [c.canvases]: [{ id: 5, title: '示例画布' }], [c.canvasItems]: [], [c.canvasRelations]: [],
      [c.scheduleTask]: { tasks: [{ id: 6, name: '示例定时任务', enabled: true }], nextBefore: null },
    }
    return { ok: true, result: data[channel] }
  })
  const app = createApp({
    setup() {
      const link = (type: string, path: string) => () =>
        `<a class="chat-object-card" data-object-type="${type}" href="gugu://${path}"><span class="chat-object-card-heading"><span class="chat-object-card-title">加载中</span></span></a>`
      const cards = [
        useChatScheduleCards(link('scheduled-task', 'open-object/scheduled-task/6'), () => true),
        useChatProjectCards(link('project', 'open-object/project/3'), () => true),
        useChatNoteCards(link('note', 'open-object/note/1'), () => true),
        useChatNoteCards(link('canvas', 'open-object/canvas/5'), () => true),
        useChatSkillCards(link('skill', 'open-skill/demo'), () => true),
      ]
      return () => cards.map(card => card.value).join('')
    },
  })
  const pinia = createPinia()
  app.use(pinia).use(i18n)
  installChatRuntime(app, pinia)
  const root = document.createElement('div')
  app.mount(root)
  try {
    const { mind, site, projects } = app.runWithContext(() => ({
      mind: inject(mindAccessKey)!, projects: inject(projectAccessKey)!, site: inject(chatCitationSiteKey)!,
    }))
    expect((await mind.refSuggest('示例')).map(item => item.type).sort())
      .toEqual(['canvas_note', 'client', 'event', 'file', 'project', 'skill'])
    expect(await projects.list()).toEqual([{ id: 3 }])
    expect((await downloadDesktopAgentAttachment('demo')).blob.type).toBe('image/png')
    expect(await requestDesktopAgentModel({ action: 'chat_list' })).toMatchObject({ defaultId: 'demo' })
    const onRun = vi.fn()
    const unsubscribe = subscribeDesktopAgentRunChanges(onRun)
    ipc.emit(c.agentRunChanged, {}, 42, true)
    unsubscribe()
    ipc.emit(c.agentRunChanged, {}, 43)
    expect(onRun.mock.calls.map(call => call.slice(0, 2))).toEqual([[42, true]])
    expect(await site('https://example.test')).toEqual({ name: '示例站点' })
    expect(denied).toEqual([])
    await vi.waitFor(() => {
      for (const title of ['示例定时任务', '示例笔记', '示例画布', '示例项目', '示例技能'])
        expect(root.textContent).toContain(title)
    })
  } finally {
    app.unmount()
  }
})

it('模型配置变更只通知本窗口一次，其他窗口的消息同步刷新缓存且不回传', async () => {
  const { notifyModelConfigChanged, subscribeModelConfigChanged } = await import('@/services/modelConfigEvents')
  const post = vi.fn()
  const close = vi.fn()
  let receive: (event: { data: string }) => void
  vi.stubGlobal('BroadcastChannel', class {
    postMessage = post
    close = close
    set onmessage(listener: typeof receive) { receive = listener }
  })
  const refresh = vi.fn()
  const invalidate = vi.fn()
  window.addEventListener('gugu-chat-models-changed', invalidate, true)
  const stop = subscribeModelConfigChanged(refresh)
  try {
    notifyModelConfigChanged()
    expect(refresh).toHaveBeenCalledOnce()
    receive!({ data: 'changed' })
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(invalidate).toHaveBeenCalledTimes(2)
    expect(post).toHaveBeenCalledOnce()
  } finally {
    stop()
    window.removeEventListener('gugu-chat-models-changed', invalidate, true)
  }
  expect(close).toHaveBeenCalledOnce()
})
