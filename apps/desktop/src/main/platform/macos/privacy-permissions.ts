import { createSocket } from 'node:dgram'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, ipcMain, nativeImage, screen, shell, type App, type WebContents } from 'electron'

/** 受控的 macOS 隐私与安全性面板白名单；禁止渲染进程传入任意 URL。 */
export type MacPrivacyPane =
  | 'localNetwork'
  | 'fullDiskAccess'
  | 'screenCapture'
  | 'accessibility'
  | 'microphone'
  | 'calendars'

const MAC_PRIVACY_PANE_URLS: Readonly<Record<MacPrivacyPane, string>> = {
  localNetwork: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_LocalNetwork',
  fullDiskAccess: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_AllFiles',
  screenCapture: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_ScreenCapture',
  accessibility: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Accessibility',
  microphone: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Microphone',
  calendars: 'x-apple.systempreferences:com.apple.settings.PrivacySecurity.extension?Privacy_Calendars',
}

const MAC_PRIVACY_PANE_LABELS: Readonly<Record<MacPrivacyPane, string>> = {
  localNetwork: '本地网络',
  fullDiskAccess: '完全磁盘访问权限',
  screenCapture: '录屏与系统录音',
  accessibility: '辅助功能',
  microphone: '麦克风',
  calendars: '日历',
}

/** 仅这些 macOS 隐私面板支持手动拖入 `.app` 添加；「本地网络」必须由应用主动触发系统弹窗。 */
const DRAGGABLE_PRIVACY_PANES: ReadonlySet<MacPrivacyPane> = new Set([
  'fullDiskAccess',
  'screenCapture',
  'accessibility',
])

const HELPER_IPC = {
  drag: 'gugu-mac-privacy-helper:drag',
  reveal: 'gugu-mac-privacy-helper:reveal',
  close: 'gugu-mac-privacy-helper:close',
} as const

let helperWindow: BrowserWindow | null = null
let helperIpcRegistered = false
let helperAppRef: App | null = null

export function resolveMacAppBundlePath(): string | undefined {
  const matched = /^(.*?\.app)\/Contents\/MacOS\//u.exec(process.execPath)
  const bundlePath = matched?.[1]
  return bundlePath && existsSync(bundlePath) ? bundlePath : undefined
}

async function loadMacAppIcon(app: App, bundlePath?: string) {
  // 优先读取 PNG 图标，避免 macOS 打包版直接把 .icns 转为 data URL 时渲染成默认网格占位图。
  const candidates = [
    join(app.getAppPath(), 'assets/icon-macos.png'),
    join(process.resourcesPath, 'app/assets/icon-macos.png'),
    join(process.resourcesPath, 'app.asar.unpacked/assets/icon-macos.png'),
    join(app.getAppPath(), 'assets/icon.png'),
    join(process.resourcesPath, 'app/assets/icon.png'),
    ...(bundlePath ? [
      join(bundlePath, 'Contents/Resources/app.asar/assets/icon-macos.png'),
      join(bundlePath, 'Contents/Resources/icon.icns'),
    ] : []),
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const loaded = nativeImage.createFromPath(candidate)
    if (!loaded.isEmpty()) return loaded
  }
  if (bundlePath) {
    const fileIcon = await app.getFileIcon(bundlePath, { size: 'normal' })
    if (!fileIcon.isEmpty()) return fileIcon
  }
  return nativeImage.createEmpty()
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

function buildHelperHtml(paneLabel: string, iconDataUrl: string) {
  const safeLabel = escapeHtml(paneLabel)
  const img = iconDataUrl
    ? `<img src="${iconDataUrl}" alt="Gugu" class="icon" draggable="false" />`
    : '<div class="icon-fallback">G</div>'
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { background: transparent; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif; user-select: none; overflow: hidden; }
  .card {
    display: flex; align-items: center; gap: 12px;
    width: 300px; height: 84px; padding: 12px 14px;
    border-radius: 16px;
    background: rgba(255, 255, 255, 0.94);
    border: 1px solid rgba(0, 0, 0, 0.12);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.18);
    backdrop-filter: blur(20px);
    -webkit-app-region: drag;
  }
  @media (prefers-color-scheme: dark) {
    .card { background: rgba(40, 40, 42, 0.94); border-color: rgba(255, 255, 255, 0.16); color: #f5f5f7; }
    .sub { color: rgba(245, 245, 247, 0.72); }
    .btn { background: rgba(255, 255, 255, 0.12); color: #f5f5f7; border-color: rgba(255, 255, 255, 0.18); }
    .close { color: rgba(245, 245, 247, 0.6); }
  }
  .drag-target {
    flex: none; width: 52px; height: 52px; display: grid; place-items: center;
    cursor: grab; -webkit-app-region: no-drag; border-radius: 12px;
  }
  .drag-target:active { cursor: grabbing; }
  .icon { width: 52px; height: 52px; border-radius: 12px; display: block; pointer-events: none; }
  .icon-fallback { width: 48px; height: 48px; border-radius: 12px; display: grid; place-items: center; font-weight: 700; background: #6b5344; color: #fff; }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
  .title { font-size: 12px; font-weight: 600; line-height: 1.3; }
  .sub { font-size: 11px; color: rgba(0, 0, 0, 0.62); line-height: 1.3; }
  .actions { display: flex; align-items: center; gap: 6px; -webkit-app-region: no-drag; }
  .btn {
    padding: 3px 8px; border-radius: 6px; font-size: 11px; cursor: pointer;
    background: rgba(0, 0, 0, 0.06); color: #1d1d1f; border: 1px solid rgba(0, 0, 0, 0.12);
  }
  .close {
    flex: none; align-self: flex-start; border: none; background: transparent; cursor: pointer;
    font-size: 16px; line-height: 1; color: rgba(0, 0, 0, 0.45); padding: 2px 4px;
    -webkit-app-region: no-drag;
  }
</style>
</head>
<body>
  <div class="card">
    <div id="drag" class="drag-target" draggable="true" title="拖入「${safeLabel}」列表">${img}</div>
    <div class="body">
      <div class="title">拖入「${safeLabel}」列表</div>
      <div class="actions">
        <button id="reveal" class="btn" type="button">在 Finder 中显示</button>
      </div>
    </div>
    <button id="close" class="close" type="button" aria-label="关闭">×</button>
  </div>
  <script>
    const api = window.macPrivacyHelper
    document.getElementById('drag')?.addEventListener('dragstart', (event) => {
      event.preventDefault()
      api?.dragStart()
    })
    document.getElementById('reveal')?.addEventListener('click', () => api?.showInFinder())
    document.getElementById('close')?.addEventListener('click', () => api?.close())
  </script>
</body>
</html>`
}

function ensureHelperIpc() {
  if (helperIpcRegistered) return
  helperIpcRegistered = true
  ipcMain.on(HELPER_IPC.drag, event => {
    if (!helperWindow || helperWindow.isDestroyed() || event.sender !== helperWindow.webContents || !helperAppRef) return
    void startMacAppBundleDrag(event.sender, helperAppRef)
  })
  ipcMain.on(HELPER_IPC.reveal, event => {
    if (!helperWindow || helperWindow.isDestroyed() || event.sender !== helperWindow.webContents) return
    const bundlePath = resolveMacAppBundlePath()
    if (bundlePath) shell.showItemInFolder(bundlePath)
  })
  ipcMain.on(HELPER_IPC.close, event => {
    if (!helperWindow || helperWindow.isDestroyed() || event.sender !== helperWindow.webContents) return
    helperWindow.close()
  })
}

/** 打开置顶拖拽引导浮窗，方便用户直接把应用图标拖入系统设置或从 Finder 定位。 */
export async function showMacAppDragHelperWindow(app: App, pane: MacPrivacyPane): Promise<void> {
  if (process.platform !== 'darwin') return
  const preload = join(app.getAppPath(), 'dist/preload/mac-privacy-helper.cjs')
  if (!existsSync(preload)) return
  ensureHelperIpc()
  helperAppRef = app
  const bundlePath = resolveMacAppBundlePath()
  const loaded = await loadMacAppIcon(app, bundlePath)
  const iconDataUrl = loaded.isEmpty() ? '' : loaded.resize({ width: 104, height: 104 }).toDataURL()
  const workArea = screen.getPrimaryDisplay().workArea
  const width = 300
  const height = 84
  const x = Math.round(workArea.x + (workArea.width - width) / 2)
  const y = Math.round(workArea.y + workArea.height - height - 28)

  if (helperWindow && !helperWindow.isDestroyed()) {
    helperWindow.setBounds({ x, y, width, height })
    helperWindow.showInactive()
    return
  }

  const win = new BrowserWindow({
    x, y, width, height,
    type: 'panel',
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    focusable: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.setAlwaysOnTop(true, 'floating')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.showInactive()
  })
  win.on('closed', () => {
    if (helperWindow === win) helperWindow = null
  })
  helperWindow = win
  const html = buildHelperHtml(MAC_PRIVACY_PANE_LABELS[pane], iconDataUrl)
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

/** 探测当前运行进程（dev 下为 Electron，打包后为 Gugu.app）是否具有 macOS 本地网络权限。 */
export async function checkMacLocalNetworkPermission(): Promise<'granted' | 'denied' | 'unsupported'> {
  if (process.platform !== 'darwin') return 'unsupported'
  return new Promise(resolve => {
    let settled = false
    const socket = createSocket('udp4')
    const finish = (status: 'granted' | 'denied' | 'unsupported') => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { socket.close() } catch { /* 已关闭 */ }
      resolve(status)
    }
    const timer = setTimeout(() => finish('unsupported'), 1500)
    socket.once('error', error => {
      const code = (error as NodeJS.ErrnoException).code
      if (code === 'EHOSTUNREACH' || code === 'EPERM' || code === 'ENETUNREACH' || code === 'EACCES') {
        finish('denied')
        return
      }
      finish('unsupported')
    })
    socket.bind(0, () => {
      // 发送 1 字节无害的 mDNS 组播包，仅检测当前进程的本地网络访问权，不触碰任何业务服务器。
      socket.send(Buffer.alloc(1), 5353, '224.0.0.251', error => {
        if (!error) {
          finish('granted')
          return
        }
        const code = (error as NodeJS.ErrnoException).code
        if (code === 'EHOSTUNREACH' || code === 'EPERM' || code === 'ENETUNREACH' || code === 'EACCES') {
          finish('denied')
          return
        }
        finish('unsupported')
      })
    })
  })
}

/** 打开对应的 macOS 系统设置隐私面板；仅对支持拖入的面板弹出置顶拖拽引导浮窗。 */
export async function openMacPrivacyPane(pane: MacPrivacyPane, app?: App): Promise<void> {
  if (process.platform !== 'darwin') return
  await shell.openExternal(MAC_PRIVACY_PANE_URLS[pane])
  if (app && DRAGGABLE_PRIVACY_PANES.has(pane)) await showMacAppDragHelperWindow(app, pane)
}

/** 启动当前运行 `.app` 包的原生拖拽，供用户直接拖入系统设置权限列表。 */
export async function startMacAppBundleDrag(sender: WebContents, app: App): Promise<void> {
  if (process.platform !== 'darwin') return
  const bundlePath = resolveMacAppBundlePath()
  if (!bundlePath) return
  const loaded = await loadMacAppIcon(app, bundlePath)
  const icon = loaded.isEmpty() ? loaded : loaded.resize({ width: 64, height: 64 })
  if (!icon.isEmpty()) sender.startDrag({ file: bundlePath, icon })
}
