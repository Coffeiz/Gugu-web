import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { stripCoreLoopScope, stripWebLoopScope } from './strip-loopscope.mjs'

test('桌面和 Web 发布制品移除采集依赖，保留可装载的运行入口', async () => {
  const root = mkdtempSync(join(tmpdir(), 'gugu-release-scope-'))
  try {
    function file(path, content = '') {
      const target = join(root, path)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, content)
    }
    const manifest = JSON.stringify({ type: 'module', dependencies: { '@gugu/loopscope': 'workspace:*', other: '1' },
      exports: { './desktop/loopscope-worker': './dist/runtime/desktop-loopscope-worker.js' } })
    for (const core of ['desktop', 'packages/core']) {
      file(`${core}/package.json`, manifest)
      file(`${core}/dist/runtime/desktop-loopscope.js`, 'throw new Error("采集模块不能加载")')
      file(`${core}/dist/runtime/desktop-loopscope-worker.js`)
      file(`${core}/node_modules/@gugu/loopscope/index.js`)
    }
    file('apps/web-host/package.json', manifest)
    file('apps/web-host/dist/modules/loopscope/proxy.js', 'throw new Error("采集代理不能加载")')
    file('apps/web-host/node_modules/@gugu/loopscope/index.js')
    stripCoreLoopScope(join(root, 'desktop'))
    stripWebLoopScope(root)
    for (const core of ['desktop', 'packages/core']) {
      assert.equal(existsSync(join(root, core, 'dist/runtime/desktop-loopscope-worker.js')), false)
      assert.equal(existsSync(join(root, core, 'node_modules/@gugu/loopscope')), false)
      assert.deepEqual(JSON.parse(readFileSync(join(root, core, 'package.json'), 'utf8')).dependencies, { other: '1' })
      const runtime = await import(pathToFileURL(join(root, core, 'dist/runtime/desktop-loopscope.js')).href)
      assert.equal(runtime.createDesktopLoopScope({ LOOPSCOPE_ENABLED: '1' }), undefined)
    }
    const proxy = await import(pathToFileURL(join(root, 'apps/web-host/dist/modules/loopscope/proxy.js')).href)
    assert.equal(proxy.registerLoopScopeProxyRoutes(), undefined)
    assert.equal(existsSync(join(root, 'apps/web-host/node_modules/@gugu/loopscope')), false)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
