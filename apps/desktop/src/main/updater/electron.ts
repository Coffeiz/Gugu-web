import { autoUpdater, type UpdateInfo } from 'electron-updater'
import type { UpdateBackend } from './index.js'

export function createElectronUpdateBackend(useSystemProxy: () => boolean, client = autoUpdater, validate?: (info: UpdateInfo) => void): UpdateBackend {
  client.autoDownload = false
  client.autoInstallOnAppQuit = false
  client.allowDowngrade = false
  client.logger = null
  const configureProxy = () => client.netSession.setProxy({ mode: useSystemProxy() ? 'system' : 'direct' })
  return {
    async check() {
      await configureProxy()
      const result = await client.checkForUpdates()
      if (!result?.isUpdateAvailable) return null
      validate?.(result.updateInfo)
      return result.updateInfo.version
    },
    async download(onProgress) {
      await configureProxy()
      const progress = ({ percent }: { percent: number }) => onProgress?.(percent)
      client.on('download-progress', progress)
      try {
        await client.downloadUpdate()
      } finally {
        client.removeListener('download-progress', progress)
      }
    },
    install: () => client.quitAndInstall(false, true),
  }
}
