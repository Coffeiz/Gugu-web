import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const __dirname = resolve(import.meta.dirname, '..')

// 发版门版本号：优先 git 短哈希（只在真发版/换提交时变），无 git（如 zip 部署）回退构建时间戳（每次构建必变）
const APP_VER = (() => {
  try { return execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() } catch { return String(Date.now()) }
})()

const APP_BUILT_AT = new Date().toLocaleDateString('sv') // 本地日期 YYYY-MM-DD（toISOString 会按 UTC 差一天）

// Runtime 包版本：与实际执行的代码来源保持一致——VITE_USE_LOCAL_RUNTIME=1 时
// 代码走 sibling 仓库 alias，版本也必须读 sibling；否则读 npm 安装目录。
// （此前固定 npm 优先，本地联调时 node_modules 里装着旧包就会显示错版本。）
const RUNTIME_VER = (() => {
  const npmPackage = resolve(__dirname, 'node_modules/gugu-interaction-runtime/package.json')
  const siblingPackage = resolve(__dirname, '../../../gugu-interaction-runtime/package.json')
  const candidates = process.env.VITE_USE_LOCAL_RUNTIME === '1'
    ? [siblingPackage, npmPackage]
    : [npmPackage]
  for (const p of candidates) {
    try { return JSON.parse(readFileSync(p, 'utf8')).version } catch { /* 下一个路径 */ }
  }
  return ''
})()

// 只从产品根包注入版本。构建产物按 Vite 的输出目录隔离。
export function uiRelease() {
  const manifest = '../../package.json'
  const { version } = JSON.parse(readFileSync(resolve(__dirname, manifest), 'utf8'))
  if (typeof version !== 'string' || !version.trim()) throw new Error('Missing release version in ' + manifest)
  const source = JSON.stringify({
    version, commit: APP_VER, built: APP_BUILT_AT, runtime: RUNTIME_VER || null,
  })
  const plugin: Plugin = {
    name: 'gugu-version-json',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source })
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/version.json') return next()
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(source)
      })
    },
  }
  return {
    plugin,
    define: {
      __APP_VERSION__: JSON.stringify(APP_VER),
      __APP_RELEASE__: JSON.stringify(version),
      __APP_BUILT_AT__: JSON.stringify(APP_BUILT_AT),
      __RUNTIME_VERSION__: JSON.stringify(RUNTIME_VER),
    },
  }
}
