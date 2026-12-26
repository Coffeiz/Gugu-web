import { allowsDesktopRequest } from '../src/main/chat-runtime.js'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'

const state = vi.hoisted(() => ({
  notices: [] as EventEmitter[],
  cursor: { x: 0, y: 0 },
  hitCursor: { x: 0, y: 0 },
  attach: new Map<string, (...args: unknown[]) => unknown>(),
  events: new Map<string, (...args: unknown[]) => void>(),
  windows: [] as WindowStub[],
  windowTypes: [] as (string | undefined)[],
}))

class WindowStub extends EventEmitter {
  private readonly frame = { url: '' }
  readonly webContents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false, send: vi.fn(), isLoadingMainFrame: () => false, mainFrame: this.frame,
  })
  x = 0
  y = 0
  width = 72
  height = 72
  resizable = false
  minimum = { width: 1, height: 1 }
  visible = false
  minimized = false
  pinned = false
  destroyed = false
  constructor(public parent: WindowStub | null = null) { super() }
  asWindow() { return this as unknown as BrowserWindow }
  getContentBounds() { return { x: this.x, y: this.y, width: 960, height: 600 } }
  getBounds() { return { x: this.x, y: this.y, width: this.width, height: this.height } }
  isDestroyed() { return this.destroyed }
  isVisible() { return this.visible }
  isMinimized() { return this.minimized }
  getParentWindow() { return this.parent }
  setParentWindow(parent: WindowStub | null) { this.parent = parent }
  setVisibleOnAllWorkspaces = vi.fn()
  setAlwaysOnTop(pinned: boolean) { this.pinned = pinned }
  setPosition(x: number, y: number) { this.x = x; this.y = y }
  setBounds({ x, y, width, height }: { x: number; y: number; width: number; height: number }) {
    this.setPosition(x, y)
    this.width = width
    this.height = height
  }
  setBackgroundMaterial = vi.fn()
  setBackgroundColor = vi.fn()
  focus = vi.fn()
  moveTop = vi.fn()
  setIgnoreMouseEvents = vi.fn()
  setResizable(value: boolean) { this.resizable = value }
  getMinimumSize() { return [this.minimum.width, this.minimum.height] }
  setMinimumSize(width: number, height: number) { this.minimum = { width, height } }
  show() { this.visible = true }
  showInactive() { this.visible = true }
  hide() { this.visible = false }
  destroy() { this.destroyed = true; this.emit('closed') }
  async loadURL(url: string) { this.frame.url = url }
  sender() { return { sender: this.webContents, senderFrame: this.frame } }
}

vi.mock('electron', () => ({
  app: { getAppPath: () => 'synthetic-app' }, nativeTheme: { shouldUseDarkColors: false },
  Notification: class extends EventEmitter {
    static isSupported() { return true }
    show() { state.notices.push(this) }
  },
  BrowserWindow: class extends WindowStub {
    static getFocusedWindow() { return null }
    constructor(options: { parent: WindowStub; type?: string; width?: number; height?: number }) {
      super(options.parent)
      this.width = options.width ?? this.width
      this.height = options.height ?? this.height
      state.windows.push(this)
      state.windowTypes.push(options.type)
    }
  },
  ipcMain: {
    handle: (channel: string, callback: (...args: unknown[]) => unknown) => state.attach.set(channel, callback),
    on: (channel: string, callback: (...args: unknown[]) => void) => state.events.set(channel, callback),
  },
  screen: {
    getCursorScreenPoint: () => state.hitCursor,
    getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1600, height: 900 } }],
    getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 900 } }),
  },
}))

vi.mock('../src/main/platform/windows.js', async importOriginal => ({
  ...await importOriginal<typeof import('../src/main/platform/windows.js')>(),
  secureWindow: vi.fn(),
}))

const { registerChatFabWindow } = await import('../src/main/platform/chat-fab-window.js')
const openExternalLink = vi.fn()
const { createChatFabGeometryStore, secureWindow } = await import('../src/main/platform/windows.js')
import { chatFabChannels as channels } from '../src/chat-fab-channels.js'

const uiUrl = 'gugu-desktop://app/desktop.html'

afterEach(() => {
  vi.useRealTimers()
  state.hitCursor = { x: 0, y: 0 }
  state.notices.length = 0
  state.windows.length = 0
  state.windowTypes.length = 0
  state.attach.clear()
  state.events.clear()
})

it('悬浮球为阴影留出空间，透明留边可穿透且拖动期间保留指针', async () => {
  vi.useFakeTimers()
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false,
    enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action, state.hitCursor.x, state.hitCursor.y)
  gesture('ready')
  await attaching

  expect((ball.width - 50) / 2).toBeGreaterThan(31)
  expect(960 - (ball.x + (ball.width + 50) / 2)).toBe(28)
  const webGesture = (action: string, x: number, y: number) =>
    state.events.get(channels.gesture)!(main.sender(), action, x, y)
  const startX = ball.x + ball.width / 2
  const startY = ball.y + ball.height / 2
  webGesture('down', startX, startY)
  webGesture('move', 500, 300)
  expect(ball.visible).toBe(false)
  webGesture('up', 500, 300)
  expect(ball.visible).toBe(false)
  webGesture('down', startX, startY)
  webGesture('move', 1150, 450)
  expect(ball.visible).toBe(true)
  expect(ball.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
  webGesture('up', 1150, 450)
  expect(main.webContents.send).toHaveBeenLastCalledWith(channels.ballDetached, true)
  ball.emit('show')
  state.hitCursor = { x: ball.x + 5, y: ball.y + 5 }
  await vi.advanceTimersByTimeAsync(16)
  expect(ball.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)

  state.hitCursor = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2 }
  await vi.advanceTimersByTimeAsync(16)
  expect(ball.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
  gesture('down')
  state.hitCursor = { x: ball.x + 5, y: ball.y + 5 }
  await vi.advanceTimersByTimeAsync(16)
  expect(ball.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)

  gesture('cancel')
  await vi.advanceTimersByTimeAsync(16)
  expect(ball.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
  ball.destroy()
})

it('独立聊天面板跟随悬浮球，拖回后交给主窗', async () => {
  vi.useFakeTimers()
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  const manager = registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true,
    mainWindow: () => main.asWindow() })
  manager.watchMain(main.asWindow())
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action, state.cursor.x, state.cursor.y)
  gesture('ready')
  await expect(attaching).resolves.toBe(true)
  const docked = { x: ball.x, y: ball.y }
  expect(ball.visible).toBe(false)

  main.minimized = true
  main.emit('minimize')
  expect(ball.visible).toBe(false)
  main.minimized = false
  main.emit('restore')

  state.cursor = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2 }
  gesture('down')
  state.cursor = { x: 1150, y: 650 }
  gesture('up')
  expect(ball.parent).toBeNull()
  expect(ball.pinned).toBe(true)
  expect(manager.hasVisibleDetachedWindow()).toBe(true)
  main.minimized = true
  main.emit('minimize')
  main.x = 40
  main.emit('move')
  expect(ball.visible).toBe(true)
  expect(ball.x + ball.width / 2).toBe(1150)

  gesture('down')
  gesture('up')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  const nativeType = process.platform === 'darwin' ? 'panel' : undefined
  expect(state.windowTypes).toEqual([nativeType, nativeType])
  if (process.platform === 'darwin') {
    for (const window of [ball, panel]) {
      expect(window.setVisibleOnAllWorkspaces).toHaveBeenCalledWith(false, {
        visibleOnFullScreen: false, skipTransformProcessType: true,
      })
    }
  }
  state.events.get(channels.panelReady)!(panel.sender())
  expect(main.minimized).toBe(true)
  expect(panel.visible).toBe(true)
  expect(panel.pinned).toBe(false)
  expect(ball.pinned).toBe(false)
  expect(panel.moveTop).toHaveBeenCalledOnce()
  expect(panel.webContents.send).toHaveBeenCalledWith(channels.openChat)
  const latestGeometry = () => panel.webContents.send.mock.calls.filter(([channel]) => channel === channels.panelGeometry).at(-1)?.[1]
  const compact = latestGeometry().target
  const stableFrame = panel.getBounds()
  expect(ball.y + (ball.height - 50) / 2 - (compact.y + compact.height - 4)).toBe(10)
  expect(compact.x + compact.width - 4).toBe(ball.x + (ball.width + 50) / 2)
  state.events.get(channels.panelEntered)!(panel.sender())
  const setExpanded = (expanded: boolean) => {
    state.events.get(channels.panelExpanded)!(panel.sender(), expanded)
    const [channel, geometry] = panel.webContents.send.mock.lastCall ?? []
    expect(channel).toBe(channels.panelGeometry)
    expect(geometry).toMatchObject({ duration: 420 })
    expect(panel.getBounds()).toEqual(geometry.frame)
    return geometry as { id: number; target: ReturnType<WindowStub['getBounds']> }
  }
  const finishGeometry = (id: number) => state.events.get(channels.panelGeometryDone)!(panel.sender(), id)
  const expansion = setExpanded(true)
  expect(panel.resizable).toBe(false)
  expect(panel.getBounds()).toEqual(stableFrame)
  expect(expansion.target.x + expansion.target.width - 4).toBe(ball.x + (ball.width + 50) / 2)
  expect(expansion.target.y + expansion.target.height - 4).toBe(ball.y + (ball.height + 50) / 2)
  finishGeometry(expansion.id)
  expect(panel.resizable).toBe(true)
  expect(panel.width).toBeGreaterThan(compact.width)
  expect(panel.minimum).toEqual({ width: 480, height: 360 })
  expect(expansion.target.height).toBeGreaterThan(expansion.target.width)
  const previous = panel.getBounds()
  const anchorAtWidth = ball.getBounds()
  const nativeBounds = { ...previous, x: previous.x + previous.width - 690, width: 690 }
  const preventDefault = vi.fn()
  panel.emit('will-resize', { preventDefault }, nativeBounds)
  expect(preventDefault).not.toHaveBeenCalled()
  expect(panel.getBounds()).toEqual(previous)
  panel.setBounds(nativeBounds)
  panel.emit('resize')
  expect(ball.getBounds()).toEqual(anchorAtWidth)
  panel.emit('resized')
  const beforeMove = ball.getBounds()
  panel.emit('will-move')
  panel.setPosition(panel.x + 20, panel.y + 15)
  panel.emit('move')
  panel.emit('moved')
  expect(ball.getBounds()).toMatchObject({ x: beforeMove.x + 20, y: beforeMove.y + 15 })
  state.cursor = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2 }
  const contraction = setExpanded(false)
  finishGeometry(expansion.id)
  expect(latestGeometry().settled).toBeUndefined()
  finishGeometry(contraction.id)
  expect(panel.resizable).toBe(false)
  expect(latestGeometry().target.width).toEqual(compact.width)
  expect(panel.getBounds()).toEqual(latestGeometry().frame)
  finishGeometry(setExpanded(true).id)
  expect(latestGeometry().target).toMatchObject({ width: 690, height: previous.height })

  main.minimized = false
  main.emit('restore')

  gesture('down')
  state.cursor = { x: 750, y: 430 }
  gesture('move')
  expect(panel.y + panel.height - 4).toBe(ball.y + (ball.height + 50) / 2)
  expect(panel.x + panel.width - 4).toBe(ball.x + (ball.width + 50) / 2)
  gesture('up')
  await vi.advanceTimersByTimeAsync(250)
  expect(ball.parent).toBe(main)
  expect(manager.hasVisibleDetachedWindow()).toBe(false)
  expect(ball.pinned).toBe(false)
  expect(ball.getBounds()).toMatchObject({ x: docked.x + 40, y: docked.y })
  expect(ball.visible).toBe(false)
  expect(panel.visible).toBe(false)
  expect(panel.webContents.send).toHaveBeenCalledWith(channels.closeChat, false)
  state.events.get(channels.panelClosing)!(panel.sender())
  expect(main.webContents.send).toHaveBeenLastCalledWith(channels.openChat)

})

it.each([true, false])('从主窗拖出紧凑聊天后复用原生视口并播放双向动画，收到入场通知=%s', async (entered) => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.y = 100
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true,
    mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string, x = 0, y = 0) => state.events.get(channels.gesture)!(ball.sender(), action, x, y)
  gesture('ready')
  await attaching
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  const notify = (channel: string, value?: unknown) => state.events.get(channel)!(panel.sender(), value)
  notify(channels.panelReady)
  notify(channels.panelExpanded, false)
  if (entered) notify(channels.panelEntered)
  gesture('down', ball.x + ball.width / 2, ball.y + ball.height / 2)
  gesture('move', 1200, 800)
  const beforeRelease = panel.getBounds()
  gesture('up', 1200, 800)
  expect(panel.getBounds()).toEqual(beforeRelease)
  const detachedFrame = panel.getBounds()
  expect(panel.parent).toBeNull()
  notify(channels.panelExpanded, true)
  const [channel, geometry] = panel.webContents.send.mock.lastCall ?? []
  expect(channel).toBe(channels.panelGeometry)
  expect(geometry).toMatchObject({ duration: 420, frame: detachedFrame })
  expect(panel.getBounds()).toEqual(detachedFrame)
  notify(channels.panelGeometryDone, geometry.id)
  expect(panel.resizable).toBe(true)
  expect(panel.getBounds()).toEqual(geometry.target)
  expect(panel.x + panel.width).toBe(ball.x + (ball.width + 50) / 2 + 4)
  expect(panel.width).toBe(612)
  expect(panel.height).toBeGreaterThan(panel.width)
  notify(channels.panelExpanded, false)
  const collapse = panel.webContents.send.mock.lastCall?.[1]
  expect(collapse).toMatchObject({ duration: 420, from: geometry.target })
  notify(channels.panelGeometryDone, collapse.id)
  const compact = panel.webContents.send.mock.lastCall?.[1].target
  const oldBall = ball.getBounds()
  const nativeMove = panel.setPosition.bind(panel)
  panel.setPosition = (x, y) => nativeMove(x, Math.max(31, y))
  gesture('down', oldBall.x + oldBall.width / 2, oldBall.y + oldBall.height / 2)
  gesture('move', 700, 630)
  const drag = panel.webContents.send.mock.lastCall?.[1]
  expect(panel.y).toBe(31)
  expect(drag.target.y).toBe(compact.y + ball.y - oldBall.y)
  expect(drag.frame.y).toBe(panel.y)
})

it('聊天面板再次点击时播放退场动画，旧退场通知不会隐藏重新打开的面板', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true,
    mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action, state.cursor.x, state.cursor.y)
  gesture('ready')
  await attaching
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  const notify = (channel: string) => state.events.get(channel)!(panel.sender())
  notify(channels.panelReady)
  expect(panel.visible).toBe(true)
  expect(panel.webContents.send.mock.calls.filter(([channel]) => channel === channels.openChat)).toHaveLength(1)
  expect(panel.focus).not.toHaveBeenCalled()
  notify(channels.panelEntered)
  expect(panel.focus).toHaveBeenCalledOnce()

  panel.webContents.emit('did-start-navigation', {}, uiUrl, false, true)
  expect(panel.visible).toBe(false)
  notify(channels.panelReady)
  expect(panel.visible).toBe(true)
  expect(panel.webContents.send.mock.calls.filter(([channel]) => channel === channels.openChat)).toHaveLength(2)

  expect(panel.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
  gesture('down')
  gesture('up')
  expect(panel.webContents.send).toHaveBeenLastCalledWith(channels.closeChat, true)
  expect(panel.visible).toBe(true)
  notify(channels.panelClosing)
  expect(panel.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
  expect(panel.visible).toBe(true)
  gesture('open')
  expect(panel.webContents.send.mock.calls.filter(([channel]) => channel === channels.openChat)).toHaveLength(3)
  notify(channels.panelClose)
  expect(panel.visible).toBe(true)

  notify(channels.panelClosing)
  notify(channels.panelClose)
  expect(panel.visible).toBe(false)
})

it('独立聊天与主窗口重叠时仍保留原生窗口和球', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  const preview = new WindowStub()
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false,
    enabled: () => true, mainWindow: () => main.asWindow(),
    trustsSelectionSource: event => event.sender === preview.asWindow().webContents })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string, x = 0, y = 0) => state.events.get(channels.gesture)!(ball.sender(), action, x, y)
  gesture('ready')
  await attaching
  gesture('down', ball.x + ball.width / 2, ball.y + ball.height / 2)
  gesture('up', 1060, 580)
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  state.events.get(channels.panelReady)!(panel.sender())
  expect(panel.focus).not.toHaveBeenCalled()
  state.events.get(channels.panelEntered)!(panel.sender())
  expect(panel.focus).toHaveBeenCalledOnce()
  expect(main.focus).not.toHaveBeenCalled()
  panel.focus.mockClear()
  state.events.get(channels.panelEntered)!(panel.sender())
  expect(panel.focus).not.toHaveBeenCalled()
  const originalFrame = panel.getBounds()

  expect(panel.parent).toBeNull()
  expect(panel.visible).toBe(true)
  expect(ball.visible).toBe(true)

  const references = [
    { type: 'project', id: 42, label: '示例项目' },
    { type: 'folder', id: 'personal/示例文件夹', label: '示例文件夹' },
  ]
  const drop = state.events.get(channels.dropReferences)!
  drop(ball.sender(), references)
  expect(panel.webContents.send).not.toHaveBeenCalledWith(channels.droppedReferences, references)
  ball.moveTop.mockClear()
  drop(main.sender(), references)
  expect(ball.moveTop).toHaveBeenCalled()
  expect(ball.focus).not.toHaveBeenCalled()
  expect(panel.webContents.send).toHaveBeenCalledWith(channels.droppedReferences, references)

  expect(panel.visible).toBe(true)
  expect(panel.getBounds()).toEqual(originalFrame)
  expect(panel.focus).not.toHaveBeenCalled()
  expect(panel.webContents.send.mock.calls.filter(([channel]) => channel === channels.openChat)).toHaveLength(1)

  // 已展开时从预览器提出修改，引用投递和聚焦都不能把球提到面板前。
  const expand = (value: boolean) => state.events.get(channels.panelExpanded)!(panel.sender(), value)
  panel.moveTop.mockClear()
  ball.moveTop.mockClear()
  expand(true)
  expect(panel.moveTop).toHaveBeenCalled()
  panel.moveTop.mockClear()
  const selection = { content: '正文', location: '示例.md:1', unsaved: false }
  const files = [{ type: 'file', id: 'personal/示例.md', label: '示例.md' }]
  drop(preview.sender(), files, selection)
  expect(panel.webContents.send).toHaveBeenCalledWith(channels.droppedReferences, files, selection)
  expect(panel.focus).toHaveBeenCalledBefore(panel.moveTop)
  expect(ball.moveTop).not.toHaveBeenCalled()
  expect(ball.pinned).toBe(false)
  panel.moveTop.mockClear()
  gesture('down', ball.x + ball.width / 2, ball.y + ball.height / 2)
  gesture('up', 1190, 530)
  expect(panel.moveTop).toHaveBeenCalled()
  expect(ball.moveTop).not.toHaveBeenCalled()
  expand(false)
  expect(ball.moveTop).toHaveBeenCalledOnce()
})

it('拖到屏幕上方后，首次展开复用松手时准备的原生视口', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.y = 100
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true,
    mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string, x = 0, y = 0) => state.events.get(channels.gesture)!(ball.sender(), action, x, y)
  gesture('ready')
  await attaching
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  const notify = (channel: string, value?: unknown) => state.events.get(channel)!(panel.sender(), value)
  notify(channels.panelReady)
  notify(channels.panelEntered)
  gesture('down', ball.x + ball.width / 2, ball.y + ball.height / 2)
  gesture('move', 1200, 90)
  gesture('up', 1200, 90)
  const detachedFrame = panel.getBounds()
  expect(panel.parent).toBeNull()
  notify(channels.panelExpanded, true)
  const [channel, geometry] = panel.webContents.send.mock.lastCall ?? []
  expect(channel).toBe(channels.panelGeometry)
  expect(geometry).toMatchObject({ duration: 420, frame: detachedFrame })
  expect(panel.getBounds()).toEqual(detachedFrame)
})

it('停靠的紧凑聊天首次展开时复用已准备的原生视口', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.x = 100
  main.y = 100
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false,
    enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action)
  gesture('ready')
  await attaching
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  state.events.get(channels.panelReady)!(panel.sender())
  state.events.get(channels.panelEntered)!(panel.sender())
  const compactFrame = panel.getBounds()

  state.events.get(channels.panelExpanded)!(panel.sender(), true)
  expect(panel.getBounds()).toEqual(compactFrame)
  const [channel, geometry] = panel.webContents.send.mock.lastCall ?? []
  expect(channel).toBe(channels.panelGeometry)
  expect(geometry).toMatchObject({ duration: 420, frame: compactFrame })
  expect(geometry.from.x + geometry.from.width).toBeGreaterThan(geometry.target.x)
})

it('只有独立聊天面板可以把有效的对象引用交给主窗口', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false,
    enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action)
  gesture('ready')
  await attaching
  gesture('open')
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  const open = state.attach.get(channels.openMainReference)!

  await expect(open(ball.sender(), 'event', 42)).resolves.toMatchObject({ ok: false, error: { code: 'forbidden' } })
  await expect(open(panel.sender(), 'url', 'https://example.test')).resolves.toMatchObject({ ok: false })
  await expect(open(panel.sender(), 'folder', '../目录')).resolves.toMatchObject({ ok: false })
  expect(main.focus).not.toHaveBeenCalled()

  await expect(open(panel.sender(), 'event', 42)).resolves.toEqual({ ok: true, result: null })
  expect(main.webContents.send).toHaveBeenLastCalledWith(channels.openMainReference, 'event', 42)
  expect(main.focus).toHaveBeenCalledOnce()
  await expect(open(panel.sender(), 'skill', 'U42')).resolves.toMatchObject({ ok: true })
  expect(main.webContents.send).toHaveBeenLastCalledWith(channels.openMainReference, 'skill', 'U42')
  for (const type of ['canvas', 'note', 'scheduled-task']) {
    await expect(open(panel.sender(), type, 42)).resolves.toMatchObject({ ok: true })
    expect(main.webContents.send).toHaveBeenLastCalledWith(channels.openMainReference, type, 42)
    await expect(open(panel.sender(), type, '../42')).resolves.toMatchObject({ ok: false })
  }
})

it('只有悬浮球可以接收系统文件，聊天面板就绪后收到引用', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  const reference = { type: 'file' as const, id: 'drop-example', label: '说明.md' }
  const createDroppedReference = vi.fn(async () => reference)
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false,
    enabled: () => true, mainWindow: () => main.asWindow(), createDroppedReference })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  state.events.get(channels.gesture)!(ball.sender(), 'ready')
  await attaching

  const gesture = state.events.get(channels.gesture)!
  gesture(ball.sender(), 'down', ball.x + ball.width / 2, ball.y + ball.height / 2)
  gesture(ball.sender(), 'up', 1060, 580)
  expect(ball.visible).toBe(true)
  const drop = state.events.get(channels.dropFiles)!
  const paths = ['/synthetic/说明.md']
  drop(main.sender(), paths)
  expect(state.windows).toHaveLength(1)
  drop(ball.sender(), paths)
  const panel = state.windows[1]!
  expect(secureWindow).toHaveBeenCalledWith(panel, openExternalLink, {
    uiUrl: 'gugu-desktop://app/desktop.html?chatFabPanel=1',
    isGranted: expect.any(Function), request: expect.any(Function),
  })
  expect(createDroppedReference).not.toHaveBeenCalled()

  state.events.get(channels.panelReady)!(panel.sender())
  await vi.waitFor(() => expect(panel.webContents.send).toHaveBeenCalledWith(
    channels.droppedReference, { ok: true, result: reference },
  ))
  expect(panel.moveTop).toHaveBeenCalledBefore(ball.moveTop)
  ball.moveTop.mockClear()
  state.events.get(channels.panelEntered)!(panel.sender())
  expect(panel.focus).toHaveBeenCalledBefore(ball.moveTop)
  expect(ball.visible).toBe(true)
  expect(ball.focus).not.toHaveBeenCalled()
  expect(createDroppedReference).toHaveBeenCalledExactlyOnceWith(paths[0])
  const messages = panel.webContents.send.mock.calls.map(([channel]) => channel)
  expect(messages.indexOf(channels.openChat)).toBeLessThan(messages.indexOf(channels.droppedReference))
})

it('独立窗口未就绪时保留主界面入口，其他渲染器无法冒充悬浮球', async () => {
  vi.useFakeTimers()
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true,
    mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  state.events.get(channels.gesture)!(main.sender(), 'ready')
  state.events.get(channels.gesture)!(main.sender(), 'open')
  await vi.advanceTimersByTimeAsync(10_000)
  await expect(attaching).resolves.toBe(false)
  expect(state.windows).toHaveLength(1)
  expect(state.windows[0]?.destroyed).toBe(true)
})

it('重开后恢复分离位置，屏幕移除时将球收回到可用区域', async () => {
  vi.useFakeTimers()
  const dataDirectory = mkdtempSync(join(tmpdir(), 'gugu-fab-'))
  try {
    const store = createChatFabGeometryStore(dataDirectory)
    store.save({ detachedPosition: { x: 2400, y: 650 }, expandedSize: { width: 700, height: 540 } })
    const main = new WindowStub()
    await main.loadURL(uiUrl)
    main.visible = true
    const manager = registerChatFabWindow({ openExternalLink, dataDirectory, uiUrl, preload: '合成预加载',
      panelPreload: '合成面板预加载', prewarm: false, enabled: () => true, mainWindow: () => main.asWindow() })
    const attaching = state.attach.get(channels.attach)!(main.sender())
    const ball = state.windows[0]!
    state.events.get(channels.gesture)!(ball.sender(), 'ready')
    await expect(attaching).resolves.toBe(true)
    expect(manager.hasVisibleDetachedWindow()).toBe(true)
    expect(ball.x + ball.width).toBe(1600)
    expect(ball.y).toBe(650)
    expect(store.read()).toEqual({
      detachedPosition: { x: ball.x, y: 650 }, expandedSize: { width: 700, height: 540 },
    })
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true })
  }
})

it('仅转发可信来源的选区草稿，拒绝超长内容', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  const preview = new WindowStub()
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
    prewarm: false, enabled: () => true, mainWindow: () => main.asWindow(),
    trustsSelectionSource: event => event.sender === preview.asWindow().webContents })
  const drop = state.events.get(channels.dropReferences)!
  const reference = [{ type: 'file', id: 'personal/配置.yml', label: '配置.yml' }]
  const snapshot = { location: '配置.yml:2:1–2:10', content: '超时: 10', unsaved: false }

  drop(new WindowStub().sender(), reference, snapshot)
  drop(preview.sender(), reference, { ...snapshot, content: 'x'.repeat(8001) })
  expect(main.webContents.send).not.toHaveBeenCalled()

  drop(preview.sender(), reference, snapshot)
  expect(main.webContents.send).toHaveBeenCalledExactlyOnceWith(channels.droppedReferences, reference, snapshot)
})

it('主窗口 WebContents 先销毁时，关闭悬浮球不再发送消息或抛异常', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载', prewarm: false, enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  state.events.get(channels.gesture)!(ball.sender(), 'ready', 0, 0)
  await attaching
  main.webContents.isDestroyed = () => true
  main.webContents.send.mockClear()
  expect(() => ball.destroy()).not.toThrow()
  expect(main.webContents.send).not.toHaveBeenCalled()
})

it('分离聊天窗允许 @ 搜索的全部来源及技能翻页，禁止笔记写入和资源管理', () => {
  const c = DESKTOP_CHANNELS
  for (const channel of [c.notes, c.clients, c.projects, c.calendar]) {
    expect(allowsDesktopRequest('chat', channel)).toBe(true)
  }
  for (const offset of [0, 1]) {
    expect(allowsDesktopRequest('chat', c.resources, { domain: 'skills', action: 'file-list', offset })).toBe(true)
  }
  expect(allowsDesktopRequest('chat', c.search, [], { action: 'start', references: true })).toBe(true)
  expect(allowsDesktopRequest('chat', c.search, [], { action: 'start', references: false })).toBe(false)
  expect(allowsDesktopRequest('chat', c.search, [], 'business')).toBe(false)
  expect(allowsDesktopRequest('chat', c.createNote)).toBe(false)
  for (const command of [null, undefined, { domain: 'skills', action: 'file-delete' },
    { domain: 'mcp', action: 'list' }, { domain: 'mcp', action: 'file-list' }]) {
    expect(allowsDesktopRequest('chat', c.resources, command)).toBe(false)
  }
})

it('分离窗按操作区分聊天读取和管理权限，不允许夹带其他设置', () => {
  const c = DESKTOP_CHANNELS
  for (const [channel, allowed, forbidden] of [
    [c.scheduleTask, { action: 'list' }, { action: 'run' }],
    [c.remoteAccount, { action: 'cached-profile' }, { action: 'delete-account' }],
    [c.agentModel, { action: 'chat_list' }, { action: 'delete' }],
    [c.auxiliaryModel, { action: 'list' }, { action: 'update' }],
    [c.files, { action: 'search' }, { action: 'trash' }],
    [c.updateAppearance, { automaticModeEnabled: true }, { automaticModeEnabled: true, useSystemProxy: false }],
  ] as const) {
    expect(allowsDesktopRequest('chat', channel, allowed)).toBe(true)
    expect(allowsDesktopRequest('chat', channel, forbidden)).toBe(false)
    expect(allowsDesktopRequest('main', channel, forbidden)).toBe(true)
  }
  expect(allowsDesktopRequest('chat', c.remoteLogout)).toBe(false)
})

it('仅信任主窗的有效回复通知，点击后唤醒主窗并打开指定会话', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
    enabled: () => false, mainWindow: () => main.asWindow() })
  const send = state.events.get(channels.notifyReply)!
  send(new WindowStub().sender(), 8, 'zh-CN')
  send(main.sender(), -1, 'zh-CN')
  expect(state.notices).toHaveLength(0)
  send(main.sender(), 8, 'zh-CN')
  expect(main.visible).toBe(false)
  state.notices[0]!.emit('click')
  expect(main.visible).toBe(true)
  expect(main.webContents.send).toHaveBeenCalledWith(channels.openChat, 8)
})

it('通知权限仅对可信窗口开放，站内通知需授权后点击唤醒主窗并打开通知中心', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  let permission: 'granted' | 'denied' | 'default' | 'unsupported' = 'default'
  const request = vi.fn(async () => permission)
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
    enabled: () => false, mainWindow: () => main.asWindow(),
    notificationPermission: { status: async () => permission, request } })
  const handle = state.attach.get(channels.notificationPermission)!
  expect(await handle(new WindowStub().sender(), 'request')).toBe('unsupported')
  expect(request).not.toHaveBeenCalled()
  expect(await handle(main.sender(), 'status')).toBe('default')
  expect(await handle(main.sender(), 'request')).toBe('default')
  expect(request).toHaveBeenCalledOnce()
  const notify = state.events.get(channels.notifyInbox)!
  notify(main.sender(), 'zh-CN')
  await Promise.resolve()
  expect(state.notices).toHaveLength(0)
  permission = 'granted'
  notify(main.sender(), 'zh-CN')
  await vi.waitFor(() => expect(state.notices).toHaveLength(1))
  state.notices[0]!.emit('click')
  expect(main.visible).toBe(true)
  expect(main.webContents.send).toHaveBeenCalledWith(channels.openNotifications)
  notify(main.sender(), 42)
  await Promise.resolve()
  expect(state.notices).toHaveLength(1)
})

it('分离模式点击通知等待面板就绪，保留主窗最小化状态', async () => {
  vi.useFakeTimers()
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
    prewarm: false, enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string, x: number) => state.events.get(channels.gesture)!(ball.sender(), action, x, 350)
  gesture('ready', 500)
  await attaching
  gesture('down', 500)
  gesture('move', 1150)
  gesture('up', 1150)
  main.minimized = true
  state.events.get(channels.notifyReply)!(main.sender(), 42, 'zh-CN')
  state.notices[0]!.emit('click')
  const panel = state.windows[1]!
  expect(panel.webContents.send).not.toHaveBeenCalledWith(channels.openChat, 42)
  state.events.get(channels.panelReady)!(panel.sender())
  expect(panel.webContents.send).toHaveBeenCalledWith(channels.openChat, 42)
  expect(main.focus).not.toHaveBeenCalled()
})

it('分离面板拖动或缩放越过屏幕边缘时，咕咕球钳制在可见区域且不保存越界位置', async () => {
  vi.useFakeTimers()
  const dataDirectory = mkdtempSync(join(tmpdir(), 'gugu-fab-'))
  try {
    const store = createChatFabGeometryStore(dataDirectory)
    const main = new WindowStub()
    await main.loadURL(uiUrl)
    main.visible = true
    registerChatFabWindow({ openExternalLink, dataDirectory, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
      prewarm: false, enabled: () => true, mainWindow: () => main.asWindow() })
    const attaching = state.attach.get(channels.attach)!(main.sender())
    const ball = state.windows[0]!
    const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action, state.cursor.x, state.cursor.y)
    gesture('ready')
    await expect(attaching).resolves.toBe(true)
    state.cursor = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2 }
    gesture('down')
    state.cursor = { x: 1400, y: 760 }
    gesture('up')
    expect(ball.parent).toBeNull()
    gesture('down')
    gesture('up')
    const panel = state.windows[1]!
    state.events.get(channels.panelReady)!(panel.sender())
    state.events.get(channels.panelEntered)!(panel.sender())
    state.events.get(channels.panelExpanded)!(panel.sender(), true)
    const expansion = panel.webContents.send.mock.lastCall?.[1] as { id: number }
    state.events.get(channels.panelGeometryDone)!(panel.sender(), expansion.id)
    expect(panel.resizable).toBe(true)

    panel.emit('will-move')
    panel.setPosition(panel.x + 3000, panel.y + 3000)
    panel.emit('move')
    panel.emit('moved')
    await vi.advanceTimersByTimeAsync(1)
    expect(ball.x).toBe(1600 - 128)
    expect(ball.y).toBe(900 - 128)
    expect(store.read().detachedPosition).toEqual({ x: ball.x, y: ball.y })

    const grown = { ...panel.getBounds(), width: panel.width + 2000, height: panel.height + 2000 }
    panel.emit('will-resize', { preventDefault: vi.fn() }, grown)
    panel.setBounds(grown)
    panel.emit('resize')
    expect(ball.x).toBe(1600 - 128)
    expect(ball.y).toBe(900 - 128)
    panel.emit('resized')
    await vi.advanceTimersByTimeAsync(1)
    expect(store.read().detachedPosition).toEqual({ x: ball.x, y: ball.y })
  } finally {
    rmSync(dataDirectory, { recursive: true, force: true })
  }
})

it('分离窗口完全落在显示器可见区域外时不算可见，让 Dock 能恢复主窗口', async () => {
  const main = new WindowStub()
  await main.loadURL(uiUrl)
  main.visible = true
  const manager = registerChatFabWindow({ openExternalLink, uiUrl, preload: '合成预加载', panelPreload: '合成面板预加载',
    prewarm: false, enabled: () => true, mainWindow: () => main.asWindow() })
  const attaching = state.attach.get(channels.attach)!(main.sender())
  const ball = state.windows[0]!
  const gesture = (action: string) => state.events.get(channels.gesture)!(ball.sender(), action, state.cursor.x, state.cursor.y)
  gesture('ready')
  await attaching
  state.cursor = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2 }
  gesture('down')
  state.cursor = { x: 1150, y: 650 }
  gesture('up')
  expect(manager.hasVisibleDetachedWindow()).toBe(true)
  ball.x = 1600
  ball.y = 650
  expect(ball.visible).toBe(true)
  expect(manager.hasVisibleDetachedWindow()).toBe(false)
  ball.x = 1600 - 128
  expect(manager.hasVisibleDetachedWindow()).toBe(true)
})
