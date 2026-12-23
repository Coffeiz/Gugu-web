import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { nativeImage, shell, type App, type WebContents } from 'electron'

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

/** 打开对应的 macOS 系统设置隐私面板；非 macOS 平台安全忽略。 */
export async function openMacPrivacyPane(pane: MacPrivacyPane): Promise<void> {
  if (process.platform !== 'darwin') return
  await shell.openExternal(MAC_PRIVACY_PANE_URLS[pane])
}

/** 启动当前运行 `.app` 包的原生拖拽，供用户直接拖入系统设置权限列表。 */
export async function startMacAppBundleDrag(sender: WebContents, app: App): Promise<void> {
  if (process.platform !== 'darwin') return
  const matched = /^(.*?\.app)\/Contents\/MacOS\//u.exec(process.execPath)
  const bundlePath = matched?.[1]
  if (!bundlePath || !existsSync(bundlePath)) return
  const iconPath = join(app.getAppPath(), 'assets/icon-macos.png')
  const loaded = existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath)
    : await app.getFileIcon(bundlePath, { size: 'normal' })
  const icon = loaded.isEmpty() ? loaded : loaded.resize({ width: 64, height: 64 })
  if (!icon.isEmpty()) sender.startDrag({ file: bundlePath, icon })
}
