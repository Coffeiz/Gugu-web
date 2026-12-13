// 检查共享包的源码和发布入口，工程脚本与测试不参与业务源码检查。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const packages = new URL('../../packages/', import.meta.url)
const failures = new Set()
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
  checkTarget(name, [pkg.exports, pkg.main, pkg.module, pkg.bin])
  for (const dir of ['', 'src']) {
    const path = new URL(dir ? dir + '/' : './', root)
    if (!existsSync(path)) continue
    for (const file of readdirSync(path, { recursive: Boolean(dir) })) {
      if (/\.[cm]?jsx?$/.test(file) && !/\.(test|spec)\.[cm]?jsx?$/.test(file))
        failures.add(join(name, dir, file))
    }
  }
}
if (failures.size) {
  console.error('共享包业务源码应使用 TypeScript，编译后的 JS 入口应位于 dist：', ...failures)
  process.exitCode = 1
} else console.log('共享包源码检查通过，共 %d 个包', count)
