import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const files = ['package.json', 'apps/desktop/package.json', 'apps/web-host/package.json', 'apps/ui/package.json']
const productVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:beta|rc)\.(?:0|[1-9]\d*))?$/

export function validate(version: string, target: string) {
  if (typeof version !== 'string' || !productVersion.test(version)) throw Error('需要 x.y.z、x.y.z-beta.N 或 x.y.z-rc.N')
  if (!['both', 'desktop', 'web-host'].includes(target)) throw Error('发布目标应为 both、desktop 或 web-host')
}

export function checkRelease(directory: string, tag?: string) {
  const entries = files.map(file => ({ file, data: JSON.parse(readFileSync(join(directory, file), 'utf8')) }))
  const { version, releaseTarget } = entries[0]!.data as { version: string, releaseTarget: string }
  validate(version, releaseTarget)
  for (const { file, data } of entries) {
    if (data.version !== version) throw Error(file + ' 版本与根包不一致')
  }
  if (tag !== undefined && tag !== 'v' + version) throw Error('发布标签必须为 v' + version)
  return { version, releaseTarget, publishWeb: releaseTarget !== 'desktop' }
}
