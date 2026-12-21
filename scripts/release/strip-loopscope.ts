import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

function stripPackage(manifestPath) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  delete manifest.dependencies?.['@gugu/loopscope']
  delete manifest.exports?.['./desktop/loopscope-worker']
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
}

// 仅处理发布暂存目录。开发制品仍保留原有观测能力。
export function stripCoreLoopScope(core) {
  const runtime = join(core, 'dist/runtime')
  writeFileSync(join(runtime, 'desktop-loopscope.js'), 'export function createDesktopLoopScope() {}\n')
  for (const file of ['desktop-loopscope.d.ts', 'desktop-loopscope-worker.js', 'desktop-loopscope-worker.d.ts']) {
    rmSync(join(runtime, file), { force: true })
  }
  stripPackage(join(core, 'package.json'))
  rmSync(join(core, 'node_modules/@gugu/loopscope'), { recursive: true, force: true })
}

export function stripWebLoopScope(workspace) {
  stripCoreLoopScope(join(workspace, 'packages/core'))
  const host = join(workspace, 'apps/web-host')
  const modules = join(host, 'dist/modules/loopscope')
  rmSync(modules, { recursive: true, force: true })
  // 保留静态导入的兼容入口，但不注册路由或启动采集。
  mkdirSync(modules, { recursive: true })
  writeFileSync(join(modules, 'trace.js'), 'export function createWebLoopScopeTrace() {}\n')
  writeFileSync(join(modules, 'proxy.js'), 'export function registerLoopScopeProxyRoutes() {}\n')
  stripPackage(join(host, 'package.json'))
  for (const base of [workspace, host, join(workspace, 'node_modules/.pnpm')]) {
    rmSync(join(base, 'node_modules/@gugu/loopscope'), { recursive: true, force: true })
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3) throw new Error('请指定 Web 发布暂存工作区')
  stripWebLoopScope(process.argv[2])
}
