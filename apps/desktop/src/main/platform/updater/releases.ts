import { discoverRelease, type ReleaseInfo } from '@gugu/updater'

// 版本发现与原生安装分开。未签名构建只允许用户主动打开已校验的安装包链接。
export function desktopReleases(origin: string, current: string, request: typeof fetch, target = process.platform + '-' + process.arch) {
  if (!origin || (target !== 'darwin-arm64' && target !== 'win32-x64')) return null
  let candidate: ReleaseInfo | null = null
  return {
    async check() {
      candidate = await discoverRelease(origin, target, current, request)
      return candidate?.version ?? null
    },
    candidate: () => candidate,
  }
}
