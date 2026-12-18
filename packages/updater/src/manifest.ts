import { parseWebImage, webPlatforms, releaseFile, legacyWebFile } from './discovery.ts'
import { releaseChannel, isProductVersion } from './version.ts'

export interface ReleaseAsset {
  name: string
  size: number
  sha256: string
}

export function parseManifest(input: unknown) {
  if (!input || typeof input !== 'object') throw Error('缺少发布清单')
  const { schema, version, channel, files } = input as Record<string, unknown>
  const image = schema === 2 ? parseWebImage((input as Record<string, unknown>).image) : undefined
  if ((schema !== 1 && schema !== 2) || !isProductVersion(version) || channel !== releaseChannel(version)
    || !Array.isArray(files) || (!image && !files.length)) throw Error('发布清单格式无效')

  const names = new Set<string>()
  const assets = files.map((file: unknown): ReleaseAsset => {
    if (!file || typeof file !== 'object') throw Error('缺少发布制品')
    const { name, size, sha256 } = file as Record<string, unknown>
    if (typeof name !== 'string' || names.has(name)
      || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0
      || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256))
      throw Error('发布制品信息无效')
    names.add(name)
    return { name, size, sha256 }
  })
  const desktop = ['win-x64.exe', 'mac-arm64.dmg', 'mac-arm64.zip'].map(suffix => 'gugu-desktop-' + version + '-' + suffix)
  const pair = (name: string) => [name, name + '.sigstore.json']
  const old = pair(legacyWebFile(version))
  const web = old.some(name => names.has(name)) ? old : webPlatforms.flatMap(platform => pair(releaseFile(platform, version)))
  const allowed = new Set([...web, ...desktop, ...desktop.map(name => name + '.blockmap')])
  for (const name of names) {
    if (!allowed.has(name) || (image && web.includes(name))) throw Error('制品与版本或平台不匹配')
    const group = web.includes(name) ? web : desktop
    if (!group.every(required => names.has(required))) throw Error('发布制品不完整')
  }
  return { schema, version, channel: releaseChannel(version), files: assets, ...(image ? { image } : {}) }
}
