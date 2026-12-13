import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const metadataDir = path.join(root, 'docs/testing/metadata')
export function groupFor(file) {
  const parts = file.split('/')
  if (file.startsWith('packages/core/tests/')) return parts[3] || 'core'
  if (file.startsWith('apps/web-host/tests/')) return parts[3] || 'web-host'
  if (file.startsWith('scripts/')) return parts[1]
  if (file.startsWith('packages/')) return parts[1]
  if (file.startsWith('apps/desktop/')) return 'desktop'
  if (file.startsWith('apps/ui/e2e/')) return 'e2e'
  if (file.startsWith('apps/ui/tests/')) return parts[3] || 'web'
  if (file.startsWith('apps/ui/scripts/')) return 'ui-boundaries'
  return 'other'
}
export function loadMetadata() {
  const result = {}
  for (const name of fs.readdirSync(metadataDir).filter(name => name.endsWith('.json')).sort()) {
    const items = JSON.parse(fs.readFileSync(path.join(metadataDir, name), 'utf8'))
    for (const [file, item] of Object.entries(items)) {
      if (Object.hasOwn(result, file)) throw new Error(`重复测试元数据：${file}`)
      result[file] = item
    }
  }
  return result
}

export const testPattern = /(?:^|\/)(?:test_[^/]+\.py|[^/]+_test\.py|[^/]+\.(?:test|spec)\.(?:ts|js|mjs))$/
export const hasExplicitSkip = source => /(?:test|it|describe)\.skip\s*\(/.test(
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''),
)

export function ciFor(file) {
  if (file.startsWith('apps/web-host/')) return 'web-host'
  if (file.startsWith('apps/desktop/')) return 'desktop-node'
  if (file.startsWith('apps/ui/e2e/')) return 'e2e'
  if (file.startsWith('apps/ui/')) return 'frontend'
  if (file.startsWith('scripts/release/')) return 'docker-release'
  if (file.startsWith('scripts/licenses/')) return 'web-host'
  if (file.startsWith('loopscope/')) return 'loopscope'
  if (/^packages\/(?:core|fs)\//.test(file)) return 'core-node'
  return 'manual'
}
