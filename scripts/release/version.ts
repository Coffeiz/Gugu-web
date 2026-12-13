import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const files = ['package.json', 'apps/desktop/package.json', 'apps/web-host/package.json', 'apps/ui/package.json']
const productVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:beta|rc)\.[1-9]\d*)?$/

function validate(version: string, target: string) {
  if (typeof version !== 'string' || !productVersion.test(version)) throw Error('需要 x.y.z、x.y.z-beta.N 或 x.y.z-rc.N')
  if (!['both', 'desktop', 'web-host'].includes(target)) throw Error('发布目标应为 both、desktop 或 web-host')
}

function manifests(directory: string) {
  return files.map(file => {
    const path = join(directory, file)
    const text = readFileSync(path, 'utf8')
    return { file, path, text, data: JSON.parse(text) }
  })
}

export function checkRelease(directory: string, tag?: string) {
  const entries = manifests(directory)
  const { version, releaseTarget } = entries[0]!.data as { version: string, releaseTarget: string }
  validate(version, releaseTarget)
  for (const { file, data } of entries) {
    if (data.version !== version) throw Error(file + ' 版本与根包不一致，请运行 pnpm release:sync')
  }
  if (tag !== undefined && tag !== 'v' + version) throw Error('发布标签必须为 v' + version)
  return { version, releaseTarget, publishWeb: releaseTarget !== 'desktop' }
}

export function syncRelease(directory: string, next?: { version: string, target: string }) {
  const entries = manifests(directory)
  const version = next ? next.version : entries[0]!.data.version
  const target = next ? next.target : entries[0]!.data.releaseTarget
  validate(version, target)
  const updates = entries.map(({ path, text, file }) => {
    let updated = text.replace(/^  "version": "[^"]+"/m, '  "version": "' + version + '"')
    if (file === 'package.json') updated = updated.replace(/^  "releaseTarget": "[^"]+"/m, '  "releaseTarget": "' + target + '"')
    const data = JSON.parse(updated)
    if (data.version !== version || (file === 'package.json' && data.releaseTarget !== target)) {
      throw Error('无法更新 ' + file)
    }
    return { path, text, updated }
  })
  for (const { path, text, updated } of updates) if (updated !== text) writeFileSync(path, updated)
}

if (import.meta.main) {
  const [command, version, target, ...rest] = process.argv.slice(2)
  const directory = fileURLToPath(new URL('../../', import.meta.url))
  if (command === 'set' && version && target && !rest.length) syncRelease(directory, { version, target })
  else if (command === 'sync' && version === undefined) syncRelease(directory)
  else if (command !== 'check' || version !== undefined) throw Error('用法：pnpm release:version <version> <both|desktop|web-host>')
  const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME ?? '' : undefined
  const result = checkRelease(directory, tag)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'publish_web=' + result.publishWeb + '\n')
  console.log(result)
}
