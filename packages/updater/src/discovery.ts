import { compareVersions, isProductVersion, releaseChannel } from './version.ts'

export type Channel = ReturnType<typeof releaseChannel>
export const webPlatforms = ['linux/amd64', 'linux/arm64'] as const
export const releasePlatforms = ['win32-x64', 'darwin-arm64', ...webPlatforms] as const
export type ReleasePlatform = typeof releasePlatforms[number]

export function webPlatform(arch: string) {
  if (arch === 'x64') return 'linux/amd64'
  if (arch === 'arm64') return 'linux/arm64'
  return null
}

export function isReleasePlatform(value: unknown): value is ReleasePlatform {
  return releasePlatforms.some(platform => platform === value)
}

export function releaseTarget(platform: string) {
  switch (platform) {
    case 'win32-x64': return { product: 'desktop', suffix: '-win-x64.exe' }
    case 'darwin-arm64': return { product: 'desktop', suffix: '-mac-arm64.dmg' }
    case 'linux/amd64':
    case 'linux/arm64': return { product: 'web-host', suffix: '-' + platform.replace('/', '-') + '.tar' }
    default: throw Error('不支持的更新平台')
  }
}

export function releaseFile(platform: ReleasePlatform, version: string) {
  if (!isProductVersion(version)) throw Error('无效版本')
  const { product, suffix } = releaseTarget(platform)
  return (product === 'desktop' ? 'gugu-desktop-' : 'gugu-web-v') + version + suffix
}

export function releasePath(platform: ReleasePlatform, version: string) {
  return '/releases/v' + version + '/' + releaseFile(platform, version)
}

export function legacyWebFile(version: string) {
  return 'gugu-web-v' + version + '.tar'
}

// 无架构后缀的历史归档仅在 x86-64 上构建。
export function releaseFiles(platform: ReleasePlatform, version: string) {
  const names = [releaseFile(platform, version)]
  if (platform === 'linux/amd64') names.push(legacyWebFile(version))
  return names
}

export function httpsOrigin(address: string) {
  const url = new URL(address)
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw Error('需要 HTTPS 根地址')
  return url.origin
}

export interface ReleaseInfo {
  product: string
  channel: Channel
  platform: ReleasePlatform
  version: string
  download_url: string
  published_at: string | null
  release_notes: string
  sha256: string
  size: number
}

export async function latestRelease(origin: string, platform: ReleasePlatform, channel: Channel, request = fetch) {
  const { product } = releaseTarget(platform)
  const query = new URLSearchParams({ product, channel, platform })
  const response = await request(httpsOrigin(origin) + '/api/v1/releases/latest?' + query, {
    redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(15000),
  })
  if (response.status === 204) return null
  if (response.status !== 200) throw Error('版本查询失败')
  const data = await response.json() as ReleaseInfo
  if (!data || typeof data.version !== 'string' || data.product !== product || data.platform !== platform || data.channel !== channel ||
    releaseChannel(data.version) !== channel || !Number.isSafeInteger(data.size) || data.size <= 0 ||
    typeof data.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.sha256) ||
    typeof data.release_notes !== 'string' || data.release_notes.length > 32000 ||
    (data.published_at !== null && (typeof data.published_at !== 'string' || !Number.isFinite(Date.parse(data.published_at)))) ||
    !releaseFiles(platform, data.version).some(name =>
      data.download_url === httpsOrigin(new URL(data.download_url).origin) + '/releases/v' + data.version + '/' + name))
    throw Error('版本信息无效')
  return data
}

// 预发布用户同时接收后续正式版，正式版用户不会自动转入预发布渠道。
export async function discoverRelease(origin: string, platform: ReleasePlatform, current: string, request = fetch) {
  const channels: Channel[] = releaseChannel(current) === 'stable' ? ['stable'] : ['stable', 'beta']
  const results = await Promise.all(channels.map(channel => latestRelease(origin, platform, channel, request)))
  return results.reduce<ReleaseInfo | null>((best, item) =>
    item && compareVersions(item.version, best?.version ?? current) > 0 ? item : best, null)
}

const interval = 6 * 60 * 60 * 1000
export function scheduleChecks(check: (silent: boolean) => Promise<void>, paused = () => false) {
  let stopped = false
  let failures = 0
  let due = 0
  let pending: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout>
  function arm(delay: number) {
    if (stopped) return
    due = Date.now() + delay
    timer = setTimeout(wake, delay)
    timer.unref?.()
  }
  function run(silent = false) {
    if (pending) return pending
    if (stopped) return Promise.resolve()
    clearTimeout(timer)
    pending = Promise.resolve().then(() => check(silent)).then(() => { failures = 0 }, error => {
      failures = Math.min(8, failures + 1)
      throw error
    }).finally(() => {
      pending = undefined
      arm(failures ? Math.min(interval, 300000 * 2 ** (failures - 1)) : interval)
    })
    return pending
  }
  function wake() {
    if (stopped || pending || paused()) return
    if (Date.now() >= due) void run(true).catch(() => {})
    else {
      clearTimeout(timer)
      arm(due - Date.now())
    }
  }
  arm(10000)
  return { run, wake, stop() { stopped = true; clearTimeout(timer) } }
}
