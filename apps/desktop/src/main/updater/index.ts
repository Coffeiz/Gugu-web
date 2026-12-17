import { isProductVersion, updatePercent, type DesktopUpdateStatus } from '@gugu/updater'
import { DesktopError } from '../core-host.js'

// 签名恢复前仅允许主进程指定的官网地址，更新清单和渲染进程不能提供跳转目标。
export const desktopDownloadPage: string = ''

export async function openDownloadPage(address: string, open: (url: string) => Promise<void>, notify: (message: string) => Promise<void>) {
  if (!address) return notify('官网下载地址暂未开放，本次未下载或安装更新。')
  try {
    const url = new URL(address)
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error()
    await open(url.href)
  } catch {
    await notify('无法打开官网下载页面，请稍后重试。')
  }
}

export interface UpdateBackend {
  downloadOnly?: boolean
  check(): Promise<string | null>
  download(onProgress?: (percent: number) => void): Promise<void>
  install(): void
}
// 两种构建只在检查更新的数据源上有区别，用户操作统一在这里选择策略。
export function createDesktopUpdater(backend: UpdateBackend | null, stop: () => Promise<void>, onChange: () => void,
  open: (url: string) => Promise<void>, notify: (message: string) => Promise<void>) {
  return new DesktopUpdater(backend, stop, onChange, () => openDownloadPage(desktopDownloadPage, open, notify))
}

export class DesktopUpdater {
  private state: DesktopUpdateStatus['state']
  private version?: string
  private progress?: number
  private pending?: Promise<void>
  constructor(
    private backend: UpdateBackend | null,
    private stop: () => Promise<void>,
    private onChange: () => void = () => {},
    private manualDownload?: () => Promise<void>,
  ) {
    this.state = backend ? 'idle' : 'disabled'
  }
  status() {
    return {
      state: this.state,
      ...(!this.manualDownload && this.backend?.downloadOnly ? { downloadOnly: true } : {}),
      ...(this.progress === undefined ? {} : { progress: this.progress }),
      ...(this.version ? { version: this.version } : {}),
    }
  }
  check(): Promise<void> {
    if (this.pending) return this.pending
    if (!this.backend || !['idle', 'available', 'failed'].includes(this.state))
      return Promise.reject(
        new DesktopError('update_unavailable', '当前版本未提供可用的更新通道'),
      )
    this.state = 'checking'
    this.version = undefined
    this.onChange()
    this.pending = this.backend
      .check()
      .then((version) => {
        if (version && !isProductVersion(version)) throw new Error()
        this.version = version ?? undefined
        this.state = version ? 'available' : 'idle'
      })
      .catch(() => {
        this.state = 'failed'
        throw new DesktopError('update_failed', '更新检查失败，请稍后重试')
      })
      .finally(() => {
        this.pending = undefined
        this.onChange()
      })
    return this.pending
  }
  download(): Promise<void> {
    if (this.pending)
      return Promise.reject(new DesktopError('update_busy', '更新流程正在进行'))
    if (!this.backend || (this.state !== 'available' && !(this.backend.downloadOnly && this.state === 'downloaded')))
      return Promise.reject(
        new DesktopError('update_unavailable', '没有已确认的可下载更新'),
      )
    if (this.manualDownload) {
      this.pending = Promise.resolve().then(this.manualDownload).finally(() => { this.pending = undefined })
      return this.pending
    }
    this.state = 'downloading'
    this.progress = 0
    this.onChange()
    this.pending = this.backend
      .download(percent => {
        if (!Number.isFinite(percent)) return
        this.progress = updatePercent(percent)
        this.onChange()
      })
      .then(() => {
        this.state = 'downloaded'
      })
      .catch(() => {
        this.state = 'failed'
        throw new DesktopError('update_failed', '更新下载或校验失败，未安装更新')
      })
      .finally(() => {
        this.progress = undefined
        this.pending = undefined
        this.onChange()
      })
    return this.pending
  }
  async install(confirmed: boolean): Promise<void> {
    if (this.manualDownload || !confirmed || !this.backend || this.backend.downloadOnly || this.state !== 'downloaded')
      throw new DesktopError('update_unavailable', '更新安装需要用户确认及已校验的下载制品')
    this.state = 'installing'
    this.onChange()
    try {
      await this.stop()
      this.backend.install()
    } catch {
      this.state = 'failed'
      this.onChange()
      throw new DesktopError(
        'update_failed',
        '更新安装失败，请重新启动当前版本并检查数据状态',
      )
    }
  }
}
