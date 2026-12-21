import { compareVersions, isProductVersion } from '@gugu/updater'
import { constants, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { copyFile, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { MacUpdater } from 'electron-updater'
import { createElectronUpdateBackend } from './electron.js'
import type { UpdateBackend } from './index.js'

// 开发机显式启用，只接受回环隧道和本机固定的制品摘要。禁止使用正式更新缓存。
export function developmentUpdate(root: string, current: string, cleanup: (fn: () => Promise<void>) => void): UpdateBackend | null {
  const path = join(root, '.tools/update-lab.json')
  if (process.platform !== 'darwin' || process.arch !== 'arm64' || !existsSync(path)) return null
  try {
    const { port, version, sha512 } = JSON.parse(readFileSync(path, 'utf8'))
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || !isProductVersion(version) || compareVersions(version, current) <= 0
      || typeof sha512 !== 'string' || !/^[A-Za-z0-9+/]{86}==$/.test(sha512)) return null
    const cache = mkdtempSync(join(homedir(), 'Library/Caches/gugu-update-lab-'))
    cleanup(() => rm(cache, { recursive: true, force: true }))
    const config = join(cache, 'dev-app-update.yml')
    const url = `http://127.0.0.1:${port}/`
    writeFileSync(config, JSON.stringify({ provider: 'generic', url, updaterCacheDirName: basename(cache) }))
    const client = new MacUpdater()
    client.forceDevUpdateConfig = true
    client.updateConfigPath = config
    client.setFeedURL({ provider: 'generic', url, useMultipleRangeRequest: false })
    const backend = createElectronUpdateBackend(() => false, client, info => {
      const file = info.files[0]
      if (info.version !== version || info.files.length !== 1 || file?.sha512 !== sha512
          || file.url !== `gugu-desktop-${version}-mac-arm64.zip`) throw new Error('测试更新制品不匹配')
    })
    return {
      downloadOnly: true,
      check: backend.check,
      async download(progress) {
        // 只重置本次测试缓存，避免复测命中已下载文件，或将新版块表用于旧版 ZIP。
        await rm(join(cache, 'pending'), { recursive: true, force: true })
        await rm(join(cache, 'current.blockmap'), { force: true })
        await copyFile(join(root, `release/gugu-desktop-${current}-mac-arm64.zip`), join(cache, 'update.zip'), constants.COPYFILE_FICLONE)
        await backend.download(progress)
      },
      install() { throw new Error('测试制品不允许安装') },
    }
  } catch { return null }
}
