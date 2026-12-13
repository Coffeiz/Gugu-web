import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkRelease, syncRelease } from './version.ts'

test('统一产品版本，按实际发布目标控制镜像，并拒绝错误标签', t => {
  const root = mkdtempSync(join(tmpdir(), 'gugu-release-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const dir of ['.', 'apps/desktop', 'apps/web-host', 'apps/ui']) {
    mkdirSync(join(root, dir), { recursive: true })
    const data = dir === '.' ? { version: '2.0.0-beta.1', releaseTarget: 'both' } : { version: '1.0.0' }
    writeFileSync(join(root, dir, 'package.json'), JSON.stringify(data, null, 2))
  }
  assert.throws(() => checkRelease(root), /desktop/)
  syncRelease(root)
  assert.equal(checkRelease(root, 'v2.0.0-beta.1').publishWeb, true)
  assert.throws(() => checkRelease(root, 'v2.0.0'), /标签/)
  syncRelease(root, { version: '2.0.0-rc.1', target: 'desktop' })
  assert.equal(checkRelease(root, 'v2.0.0-rc.1').publishWeb, false)
  syncRelease(root, { version: '2.0.0', target: 'web-host' })
  assert.equal(checkRelease(root, 'v2.0.0').publishWeb, true)
  assert.throws(() => syncRelease(root, { version: 'v2.0.1', target: 'both' }))
  assert.throws(() => syncRelease(root, { version: '2.0.1', target: 'unknown' }))
  assert.equal(checkRelease(root).version, '2.0.0')
})
