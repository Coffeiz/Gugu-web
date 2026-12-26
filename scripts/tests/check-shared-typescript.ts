// Git 清单避免扫描构建输出、依赖和运行数据，同时覆盖未提交的新源码。
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { hostBoundaryErrors } from './host-boundaries.ts'

const packages = new URL('../../packages/', import.meta.url)
const failures = new Set<string>()
const repo = fileURLToPath(new URL('../', packages))
const exceptions = new Set([
  'apps/ui/public/reminder-worker.js',
  'apps/ui/stryker.config.mjs',
  'apps/web-host/deploy/production-entry.mjs',
  'loopscope/build_doc.py',
  'loopscope/doc_charts.py',
  'loopscope/doc_model.py',
])
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
  cwd: repo, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
}).split('\0')
for (const file of files) {
  if (file.endsWith('.ts') && /^(?:apps\/(?:desktop|web-host)|packages\/[^/]+\/src)\//u.test(file) && existsSync(join(repo, file))) {
    for (const error of hostBoundaryErrors(file, readFileSync(join(repo, file), 'utf8'))) failures.add(file + ' ' + error)
  }
  if (/\.(?:[cm]?jsx?|py)$/.test(file) && !exceptions.has(file) && existsSync(join(repo, file))) failures.add(file)
}
function checkTarget(name, target) {
  if (typeof target === 'string') {
    if (/\.[cm]?jsx?$/.test(target) && !target.startsWith('./dist/')) failures.add(name + '/' + target)
  } else if (target && typeof target === 'object') {
    for (const child of Object.values(target)) checkTarget(name, child)
  }
}

let count = 0
for (const name of readdirSync(packages)) {
  const root = new URL(name + '/', packages)
  const manifest = new URL('package.json', root)
  if (!existsSync(manifest)) continue
  count++
  const pkg = JSON.parse(readFileSync(manifest, 'utf8'))
  if (name === 'model-gateway') {
    for (const deps of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies, pkg.optionalDependencies]) {
      if (deps && '@gugu/core' in deps) failures.add('model-gateway 不得反向依赖 Core')
    }
  }
  checkTarget(name, [pkg.exports, pkg.main, pkg.module, pkg.bin])
  for (const dir of ['', 'src']) {
    const path = new URL(dir ? dir + '/' : './', root)
    if (!existsSync(path)) continue
    for (const file of readdirSync(path, { encoding: 'utf8', recursive: Boolean(dir) })) {
      if (/\.[cm]?jsx?$/.test(file) && !/\.(test|spec)\.[cm]?jsx?$/.test(file))
        failures.add(join(name, dir, file))
    }
  }
}
if (failures.size) {
  console.error('源码、测试与脚本应使用 TypeScript，共享包 JS 入口应位于 dist：', ...failures)
  process.exitCode = 1
} else console.log('仓库源码及共享包入口检查通过，共 %d 个包', count)
