// @vitest-environment jsdom
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import GuguChatMessageList from '@/components/common/gugu-chat/messages/GuguChatMessageList.vue'

vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string, args?: { current: number; total: number }) => key === 'viewerUi.findCount' && args ? args.current + ' / ' + args.total : key }),
}))

beforeEach(() => vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }))
afterEach(() => vi.unstubAllGlobals())

it('消息列表可以滚到底并取消旧会话滚动', async () => {
  const list = ref<InstanceType<typeof GuguChatMessageList> | null>(null)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const app = createApp(defineComponent({ setup: () => () => h(GuguChatMessageList, {
    ref: list, messages: [{ id: 1, role: 'user', text: '测试消息', time: '12:00' }],
    sessionId: 1, isGroupSession: false, interactionAnswerMode: 'composer', copiedId: null,
    voicePlayingId: null, voiceBars: [], expanded: true, resizing: false, streaming: false,
    statusKind: 'hide', statusTyped: '', sessionSettling: false,
  }) }))
  app.mount(host)
  try {
    await nextTick()
    const element = host.querySelector<HTMLElement>('.chat-messages')!
    element.scrollTo = vi.fn()
    expect(() => list.value!.scrollToBottom()).not.toThrow()
    expect(element.scrollTo).toHaveBeenCalled()
    expect(() => list.value!.cancelScroll()).not.toThrow()
  } finally {
    app.unmount()
    host.remove()
  }
})

it.each(['ctrlKey', 'metaKey'])('%s+F 在聊天内查找未挂载消息并循环跳转，退出恢复焦点', async modifier => {
  const host = document.createElement('div')
  host.className = 'chat-window'
  document.body.append(host)
  const composer = document.createElement('textarea')
  host.append(composer)
  const mount = document.createElement('div')
  host.append(mount)
  const session = ref(1)
  const app = createApp({ render: () => h(GuguChatMessageList, {
    messages: [{ id: 1, role: 'user', text: '目标 目标', time: '12:00' },
      { id: 2, role: 'ai', text: '目**标**', time: '12:01' }],
    sessionId: session.value, isGroupSession: false, interactionAnswerMode: 'composer', copiedId: null,
    voicePlayingId: null, voiceBars: [], expanded: true, resizing: false, streaming: false,
    statusKind: 'hide', statusTyped: '', sessionSettling: false,
  }) })
  app.mount(mount)
  const key = async (target: HTMLElement, key: string, options: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key, ...options })
    target.dispatchEvent(event)
    await nextTick()
    await nextTick()
    return event.defaultPrevented
  }
  try {
    const viewport = host.querySelector<HTMLElement>('.chat-messages')!
    viewport.scrollTo = vi.fn()
    expect(host.querySelector('.document-find-bar')).toBeNull()
    composer.focus()
    expect(await key(composer, 'f', { [modifier]: true })).toBe(true)
    const input = host.querySelector<HTMLInputElement>('[role=search] input')!
    expect(document.activeElement).toBe(input)
    input.value = '目标'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    const count = () => host.querySelector('.document-find-count')?.textContent?.trim()
    await vi.waitFor(() => expect(count()).toBe('1 / 3'))
    await key(input, 'Enter', { shiftKey: true })
    expect(count()).toBe('3 / 3')
    expect(viewport.scrollTo).toHaveBeenCalled()
    await key(input, 'Enter')
    expect(count()).toBe('1 / 3')
    if (modifier === 'ctrlKey') await key(input, 'Escape')
    else {
      host.querySelector<HTMLButtonElement>('[role=search] button[aria-label="sharedUi.close"]')!.click()
      await nextTick()
    }
    expect(document.activeElement).toBe(composer)
    expect(host.querySelector('[role=search]')).toBeNull()
    await key(composer, 'f', { [modifier]: true })
    session.value++
    await nextTick()
    expect(host.querySelector('[role=search]')).toBeNull()
  } finally { app.unmount(); host.remove() }
})

it('视口缩短时保持贴底，用户向上阅读后不夺回滚动位置', async () => {
  const observers = new Map<Element, () => void>()
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: () => void) {}
    observe(el: Element) { observers.set(el, this.callback) }
    unobserve(el: Element) { observers.delete(el) }
    disconnect() {}
  })
  const host = document.createElement('div')
  const app = createApp({ render: () => h(GuguChatMessageList, {
    messages: [{ id: 1, role: 'user', text: '合成消息', time: '12:00' }],
    sessionId: null, isGroupSession: false, interactionAnswerMode: 'composer', copiedId: null,
    voicePlayingId: null, voiceBars: [], expanded: true, resizing: false, streaming: true,
    statusKind: '', statusTyped: '', sessionSettling: false,
  }) })
  app.mount(host)
  try {
    await nextTick()
    const el = host.querySelector<HTMLElement>('.chat-messages')!
    let height = 400
    Object.defineProperties(el, { scrollHeight: { value: 1000 }, clientHeight: { get: () => height } })
    el.scrollTo = vi.fn((options: ScrollToOptions) => { el.scrollTop = options.top ?? 0 }) as typeof el.scrollTo
    el.scrollTop = 600
    el.dispatchEvent(new Event('scroll'))
    height = 340
    observers.get(el)!()
    expect(el.scrollTop).toBe(660)
    el.scrollTop = 560
    el.dispatchEvent(new Event('scroll'))
    height = 310
    observers.get(el)!()
    expect(el.scrollTop).toBe(560)
  } finally { app.unmount() }
})
