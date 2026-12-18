import { desktopPlatform } from './platform/index.js'
import { applicationMenuChannels, desktopBootPaintedChannel, desktopBootShownChannel, type ApplicationEditAction } from '@gugu/desktop-contracts'
import { nativeEditingChannel, type EditingFocus } from '../keyboard-editing.js'
import type {
  BrowserWindowConstructorOptions,
  BrowserWindow,
  IpcMainInvokeEvent,
  IpcMainEvent,
  Rectangle,
  Point,
  Size,
  MediaAccessPermissionRequest,
} from 'electron'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'

type WindowGeometry = Size & Partial<Point>

export function createMainWindowSizeStore(directory: string, filename = 'main-window-size.json') {
  const path = join(directory, filename)
  return {
    read(): WindowGeometry | undefined {
      try {
        const { width, height, x, y } = JSON.parse(readFileSync(path, 'utf8'))
        if (Number.isSafeInteger(width) && width > 0 && Number.isSafeInteger(height) && height > 0)
          return { width, height, ...(Number.isSafeInteger(x) && Number.isSafeInteger(y) ? { x, y } : {}) }
      } catch {
        // 尺寸文件缺失或损坏时使用默认尺寸。
      }
    },
    save({ width, height, x, y }: WindowGeometry): void {
      writeWindowGeometry(path, { width, height, x, y })
    },
  }
}

function writeWindowGeometry(path: string, geometry: object) {
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(geometry), { flag: 'wx', mode: 0o600 })
    renameSync(temporary, path)
  } finally {
    rmSync(temporary, { force: true })
  }
}

export interface ChatFabGeometry {
  detachedPosition?: Point
  expandedSize?: Size
}

export function createChatFabGeometryStore(directory: string) {
  const path = join(directory, 'chat-fab-geometry.json')
  return {
    read(): ChatFabGeometry {
      try {
        const { detachedPosition, expandedSize } = JSON.parse(readFileSync(path, 'utf8'))
        const position = detachedPosition && [detachedPosition.x, detachedPosition.y].every(Number.isSafeInteger)
          ? { x: detachedPosition.x, y: detachedPosition.y } : undefined
        const size = expandedSize && [expandedSize.width, expandedSize.height].every(Number.isSafeInteger)
          && expandedSize.width > 0 && expandedSize.height > 0
          ? { width: expandedSize.width, height: expandedSize.height } : undefined
        return { detachedPosition: position, expandedSize: size }
      } catch {
        return {}
      }
    },
    save(geometry: ChatFabGeometry): void {
      writeWindowGeometry(path, geometry)
    },
  }
}

export function createProjectWindowBoundsStore(directory: string) {
  const path = join(directory, 'project-window-bounds.json')
  return {
    read(): Rectangle | undefined {
      try {
        const { x, y, width, height } = JSON.parse(readFileSync(path, 'utf8'))
        if ([x, y, width, height].every(Number.isSafeInteger) && width > 0 && height > 0)
          return { x, y, width, height }
      } catch {
        // 首次打开或记录损坏时沿用默认布局。
      }
    },
    save({ x, y, width, height }: Rectangle): void {
      writeWindowGeometry(path, { x, y, width, height })
    },
  }
}

export function fitProjectWindowBounds(bounds: Rectangle, area: Rectangle, minimum: Size): Rectangle {
  const width = Math.max(minimum.width, Math.min(bounds.width, area.width))
  const height = Math.max(minimum.height, Math.min(bounds.height, area.height))
  return {
    x: Math.min(Math.max(area.x, bounds.x), area.x + Math.max(0, area.width - width)),
    y: Math.min(Math.max(area.y, bounds.y), area.y + Math.max(0, area.height - height)),
    width, height,
  }
}

export const DESKTOP_UI_URL = 'gugu-desktop://app/desktop.html'
export async function uiResourcePath(address: string, directory: string): Promise<string> {
  const url = new URL(address)
  if (
    url.protocol !== 'gugu-desktop:' ||
    url.hostname !== 'app' ||
    url.username ||
    url.password ||
    url.port
  )
    throw new Error('界面资源来源无效')
  const root = await realpath(directory),
    requested = decodeURIComponent(url.pathname)
  if (requested.includes('\0') || requested.includes('\\'))
    throw new Error('界面资源路径无效')
  const file = await realpath(resolve(root, `.${requested}`))
  if (!file.startsWith(root + sep) || !(await stat(file)).isFile())
    throw new Error('界面资源越界')
  return file
}

export function desktopWindowMaterial(): BrowserWindowConstructorOptions {
  return { ...desktopPlatform().windowMaterial }
}

export async function presentDesktopSecondaryWindow(window: BrowserWindow, url: string) {
  const contents = window.webContents
  let finishShowing!: () => void
  const displayed = new Promise<void>(resolve => { finishShowing = resolve })
  let shown = false
  const notifyShown = () => {
    if (shown && !window.isDestroyed()) contents.send(desktopBootShownChannel)
  }
  const showWindow = () => {
    if (!shown && !window.isDestroyed()) {
      if (process.platform === 'darwin') window.invalidateShadow()
      window.show()
      shown = true
      notifyShown()
    }
    finishShowing()
  }
  const onPainted = (event: IpcMainEvent, channel: string) => {
    if (channel !== desktopBootPaintedChannel || window.isDestroyed() || event.sender !== contents
      || event.senderFrame !== contents.mainFrame) return
    // Chromium 在静态框架解析阶段可能还未应用 URL 片段。
    if (event.senderFrame.url.split('#')[0] === url.split('#')[0]) showWindow()
  }
  // 静态骨架可显示后立即开窗，入口模块和业务数据仍可继续加载。
  contents.on('did-finish-load', notifyShown)
  contents.on('ipc-message', onPainted)
  window.once('ready-to-show', showWindow)
  window.once('closed', finishShowing)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await window.loadURL(url)
    if (!shown && !window.isDestroyed()) timer = setTimeout(showWindow, 600)
    await displayed
  } finally {
    clearTimeout(timer)
    if (!contents.isDestroyed()) {
      contents.off('did-finish-load', notifyShown)
      contents.off('ipc-message', onPainted)
    }
    window.off('ready-to-show', showWindow)
    window.off('closed', finishShowing)
  }
}

let workspaceSession: Electron.Session | undefined

export function setDesktopWindowSession(session: Electron.Session) {
  workspaceSession = session
}

export function windowOptions(
  preload: string,
  hidden = false,
  restored?: { size: WindowGeometry; workArea: WindowGeometry },
): BrowserWindowConstructorOptions {
  const minWidth = 960, minHeight = 600
  const size = restored?.size
  const workArea = restored?.workArea
  const bounds = size && workArea && size.x !== undefined && size.y !== undefined
    && workArea.x !== undefined && workArea.y !== undefined
    ? fitProjectWindowBounds({ ...size, x: size.x, y: size.y }, { ...workArea, x: workArea.x, y: workArea.y }, { width: minWidth, height: minHeight })
    : {
        width: restored ? Math.max(minWidth, Math.min(restored.size.width, restored.workArea.width)) : 1440,
        height: restored ? Math.max(minHeight, Math.min(restored.size.height, restored.workArea.height)) : 800,
      }
  return {
    title: '咕咕 · 本地工作台',
    ...desktopWindowMaterial(),
    ...desktopPlatform().mainWindowOptions,
    ...bounds,
    minWidth,
    minHeight,
    show: !hidden,
    webPreferences: {
      preload,
      ...(workspaceSession ? { session: workspaceSession } : {}),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  }
}
const editingFocus = new WeakMap<Electron.WebContents, EditingFocus>()
const rendererEditKeys = new Set(['a', 'c', 'v', 'x', 'y', 'z'])
const securedDownloadSessions = new WeakSet<Electron.Session>()
const noteExportWindows = new WeakMap<Electron.WebContents, string>()

export function dispatchWindowEdit(contents: Electron.WebContents, action: ApplicationEditAction) {
  if (contents.isDestroyed()) return
  const focus = editingFocus.get(contents) ?? 'page'
  const editorHistory = focus === 'editor' && (action === 'undo' || action === 'redo')
  if (focus === 'page' || editorHistory) contents.send(applicationMenuChannels.edit, action)
  else contents[action]()
}

type MicrophonePermission = {
  uiUrl: string
  isGranted: () => boolean
  request: () => Promise<boolean>
}

const microphoneWindows = new WeakMap<Electron.WebContents, MicrophonePermission>()
// 应用自身创建的窗口；HTML 全屏只对这些窗口放行，其余一律拒绝。
const securedWindows = new WeakSet<Electron.WebContents>()

function microphoneFor(contents: Electron.WebContents | null, isMainFrame: boolean | undefined) {
  if (!contents || !isMainFrame || contents.isDestroyed()) return
  const permission = microphoneWindows.get(contents)
  if (permission && contents.getURL() === permission.uiUrl) return permission
}

function mediaOrigin(value: string) {
  const url = URL.parse(value)
  return url ? `${url.protocol}//${url.host}` : undefined
}

export function secureWindow(window: BrowserWindow, openExternal?: (url: string, fallbackUrl?: string) => void, microphone?: MicrophonePermission, noteExportUrl?: string) {
  window.webContents.ipc.on(nativeEditingChannel, (event, focus: unknown) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    if (focus === 'page' || focus === 'native' || focus === 'editor') editingFocus.set(window.webContents, focus)
  })
  window.webContents.on('before-input-event', (_event, input) => {
    // 业务操作和富文本历史交给渲染器，原生输入框及文本剪贴板由系统处理。
    const mac = desktopPlatform().mac
    const primary = mac ? input.meta : input.control
    const key = input.key.toLowerCase()
    const focus = editingFocus.get(window.webContents) ?? 'page'
    const renderer = focus === 'page' || (mac && focus === 'editor' && (key === 'z' || key === 'y'))
    window.webContents.setIgnoreMenuShortcuts(renderer && primary && !input.alt && rendererEditKeys.has(key))
  })
  window.webContents.setWindowOpenHandler(({ url, postBody, frameName }) => {
    if (openExternal && !postBody) {
      const target = URL.parse(url)
      if (frameName === 'gugu-contact-map' && target && !target.username && !target.password) {
        const macAddress = process.platform === 'darwin' && target.origin === 'https://maps.apple.com'
          && target.pathname === '/' ? target.searchParams.get('q') : null
        const windowsAddress = process.platform === 'win32' && target.origin === 'https://www.google.com'
          && target.pathname === '/maps/search/' ? target.searchParams.get('query') : null
        if (macAddress && macAddress.length <= 500) {
          openExternal(`maps://?${new URLSearchParams({ q: macAddress })}`)
          return { action: 'deny' }
        }
        if (windowsAddress && windowsAddress.length <= 500) {
          openExternal(`bingmaps:?where=${encodeURIComponent(windowsAddress)}`, target.href)
          return { action: 'deny' }
        }
      }
      const contactLink = frameName === 'gugu-contact-handler' && (
        /^tel:\+?[0-9]{1,32}$/.test(url) ||
        /^mailto:(?:[a-z0-9_.!~*'()%-]+)@(?:[a-z0-9_.!~*'()%-]+)$/i.test(url) && url.length <= 1024
      )
      if (target && !target.username && !target.password && (contactLink || ['https:', 'http:'].includes(target.protocol)))
        openExternal(target.href)
    }
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-frame-navigate', event => {
    // 只有桌面主文档可以加载直属的预览沙箱，文件自身不能导航到其他页面。
    const main = window.webContents.mainFrame
    if (!event.isMainFrame && event.initiator === main && event.frame?.parent === main) {
      const page = URL.parse(main.url)
      if (page?.pathname === '/desktop.html' && (page.protocol === 'gugu-desktop:' && page.host === 'app'
        || page.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(page.hostname))
        && event.url === new URL('/html-preview.html', page).href) return
    }
    event.preventDefault()
  })
  const session = window.webContents.session
  securedWindows.add(window.webContents)
  if (microphone) microphoneWindows.set(window.webContents, microphone)
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    // 视频控件里的全屏按钮走 HTML 全屏，未放行会让点击完全没有反应。
    if (permission === 'fullscreen') {
      callback(!!contents && securedWindows.has(contents))
      return
    }
    const access = permission === 'media' && microphoneFor(contents, details?.isMainFrame)
    const media = (details as MediaAccessPermissionRequest | undefined)?.mediaTypes
    if (!access || details.requestingUrl !== access.uiUrl || media?.length !== 1 || media[0] !== 'audio') {
      callback(false)
      return
    }
    void access.request().then(
      granted => callback(granted && microphoneFor(contents, details.isMainFrame) === access),
      () => callback(false),
    )
  })
  session.setPermissionCheckHandler((contents, permission, requestingOrigin, details) => {
    if (permission === 'fullscreen') return !!contents && securedWindows.has(contents)
    const access = permission === 'media' && microphoneFor(contents, details?.isMainFrame)
    return !!access && details.mediaType === 'audio'
      && mediaOrigin(requestingOrigin) === mediaOrigin(access.uiUrl) && access.isGranted()
  })
  if (noteExportUrl) noteExportWindows.set(window.webContents, noteExportUrl)
  if (!securedDownloadSessions.has(session)) {
    securedDownloadSessions.add(session)
    session.on('will-download', (event, item, contents) => {
      // 同一会话可包含预览窗口。按实际发起窗口校验，只允许应用内生成的特定文件。
      if (securedWindows.has(contents) && item.getURL().startsWith('blob:')) {
        const name = item.getFilename()
        const mime = item.getMimeType().split(';', 1)[0]?.trim().toLowerCase()
        if (mime === 'image/png' && /^mermaid-diagram-[\dTZ-]+\.png$/u.test(name)) {
          item.setSaveDialogOptions({ defaultPath: name, filters: [{ name: 'PNG', extensions: ['png'] }] })
          return
        }
        const noteUrl = noteExportWindows.get(contents)
        if (noteUrl && contents.getURL() === noteUrl && mime === 'text/markdown'
          && /^[^<>:"/\\|?*\p{Cc}]{1,60}\.md$/u.test(name)) {
          item.setSaveDialogOptions({ defaultPath: name, filters: [{ name: 'Markdown', extensions: ['md'] }] })
          return
        }
      }
      event.preventDefault()
    })
  }
}
export function trustedCaller(
  event: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>,
  windows: readonly BrowserWindow[],
  uiUrl: string,
): boolean {
  return windows.some(
    (window) =>
      !window.isDestroyed() &&
      event.sender === window.webContents &&
      event.senderFrame === window.webContents.mainFrame &&
      event.senderFrame.url === uiUrl,
  )
}
