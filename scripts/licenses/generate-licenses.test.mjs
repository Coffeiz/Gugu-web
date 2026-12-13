import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { generateReport } from './generate-licenses.mjs'

test('许可清单沿工作区链接追踪多版本依赖，排除开发包和未使用的包，缺失必需依赖时失败', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'gugu-notices-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function pkg(directory, name, version, fields = {}) {
    const dir = join(root, directory)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, version, license: 'MIT', ...fields }))
    return dir
  }
  const host = pkg('apps/web-host', 'app', '1', {
    dependencies: { shared: 'workspace:*', dep: '1' }, devDependencies: { helper: '1' },
  })
  const shared = pkg('packages/shared', 'shared', '1', { dependencies: { dep: '2' } })
  pkg('apps/web-host/node_modules/helper', 'helper', '1')
  pkg('apps/web-host/node_modules/dep', 'dep', '1')
  symlinkSync(shared, join(host, 'node_modules/shared'), 'junction')
  const generate = () => generateReport(root, 'web-host', 'apps/web-host', '测试宿主')
  assert.throws(generate, /shared → dep/)
  pkg('packages/shared/node_modules/dep', 'dep', '2', {
    license: { type: 'Apache-2.0' }, optionalDependencies: { unavailable: '1' },
  })
  const result = generate()
  assert.deepEqual(result.dependencies.map(({ name, version, license }) => [name, version, license]),
    [['dep', '1', 'MIT'], ['dep', '2', 'Apache-2.0']])
  assert.ok(result.packageManifests.includes('packages/shared/package.json'))
})
