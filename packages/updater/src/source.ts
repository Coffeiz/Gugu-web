import type { releaseChannel } from './version.ts'

export function desktopSource(target: string, channel: ReturnType<typeof releaseChannel> = 'stable') {
  if (channel !== 'stable' && channel !== 'beta') throw Error('不支持的更新渠道')
  if (!/^(darwin-arm64|win32-(arm64|x64))$/.test(target)) throw Error('不支持的更新平台')
  const mac = target.startsWith('darwin-')
  return {
    path: channel + '/' + target + '/',
    tag: channel + '-' + target,
    metadata: mac ? 'latest-mac.yml' : 'latest.yml',
    archive: mac ? '.zip' : '.exe',
  }
}

export function feedUrl(root: string, target: string, channel: ReturnType<typeof releaseChannel> = 'stable') {
  const url = new URL(root)
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    throw Error('更新源需要有效的 HTTPS 根地址')
  return url.href.replace(/\/+$/, '') + '/' + desktopSource(target, channel).path
}
