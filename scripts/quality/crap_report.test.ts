import test from 'node:test'
import assert from 'node:assert/strict'
import { functions, ratio, score } from './crap_report.ts'
import { input, validate, inside, root } from './report.ts'

test('复杂度评分与风险阈值', () => {
  assert.deepEqual(score(2, 0.5), { crap: 2.5, risk: '低' })
  assert.equal(score(15, 1).risk, '中')
  assert.equal(score(30, 1).risk, '高')
})
test('仅计算函数范围内可执行行，空区间不虚报覆盖率', () => {
  const lines = new Map([
    [1, 1],
    [2, 0],
    [3, 1],
    [8, 0],
  ])
  assert.equal(ratio(lines, 2, 4), 0.5)
  assert.equal(ratio(lines, 4, 7), null)
})
test('嵌套函数的条件不重复计入父函数复杂度', () => {
  const rows = functions('sample.ts', 'function a(){ if (x&&y) return 1; const b=()=>z?1:0 }')
  assert.deepEqual(
    rows.map((f) => [f.name, f.cc]),
    [
      ['a', 3],
      ['b', 2],
    ],
  )
})
test('拒绝空范围、越界路径、缺失文件与未登记的函数用例', () => {
  assert.throws(() => validate([]))
  for (const path of [root, '../other', 'apps/ui/missing-test-fixture.ts']) assert.throws(() => input(path))
  assert.throws(() => inside(root, root + '/../other'))
  assert.throws(() =>
    validate([
      {
        source: 'apps/ui/package.json',
        tests: ['apps/ui/package.json'],
        function_tests: { f: ['unknown.ts'] },
      },
    ]),
  )
})

import { assertSafeReport } from './report.ts'
import { mkdtempSync, rmSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('报告拒绝敏感字段和本地仓库绝对路径', () => {
  for (const key of [
    'chat_id',
    'promptText',
    'attachment_content',
    'raw_output',
    'stdout',
    'apiKey',
    'api_key',
    'authorization',
    'access_token',
    'password',
    'secret',
    'token',
  ])
    assert.throws(() => assertSafeReport(JSON.stringify({ nested: { [key]: 'example' } })))
  assert.throws(() => assertSafeReport(JSON.stringify({ file: root })))
  assert.doesNotThrow(() => assertSafeReport(JSON.stringify({ source: 'apps/ui/example.ts' })))
})

test('报告路径无法通过目录链接写到范围外，即使目标尚不存在', () => {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'report-test-'))
  try {
    const link = join(folder, 'link')
    symlinkSync(join(folder, 'missing'), link, process.platform === 'win32' ? 'junction' : 'dir')
    assert.throws(() => inside(folder, join(link, 'output.json')))
    const file = join(folder, 'new', 'result.json')
    assert.equal(inside(folder, file), file)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'

test('报告区分超时和进程失败，不记录子进程输出，禁止静默覆盖', () => {
  const folder = mkdtempSync(join(realpathSync(tmpdir()), 'quality-cli-'))
  try {
    for (const dir of ['scripts/quality', 'apps/ui/node_modules/vitest', 'docs/reports'])
      mkdirSync(join(folder, dir), { recursive: true })
    copyFileSync(new URL('./report.ts', import.meta.url), join(folder, 'scripts/quality/report.ts'))
    writeFileSync(join(folder, 'scripts/quality/crap_scope.json'), '{}')
    writeFileSync(
      join(folder, 'apps/ui/node_modules/vitest/vitest.mjs'),
      "console.error('private-output');process.exit(7)",
    )
    const entry = join(folder, 'test.ts')
    const invoke = (...args: string[]) =>
      spawnSync(process.execPath, [entry, ...args], { cwd: folder, encoding: 'utf8' })
    writeFileSync(
      entry,
      `import {cli} from './scripts/quality/report.ts'
      cli('crap',(_,__,execute)=>{execute(['vitest']);execute(['vitest'],1);return []})`,
    )
    const run = invoke()
    assert.equal(run.status, 1)
    const dir = join(folder, 'docs/reports')
    const files = readdirSync(dir)
    assert.equal(files.length, 2)
    const json = readFileSync(
      join(
        dir,
        files.find((x) => x.endsWith('.json'))!,
      ),
      'utf8',
    )
    assert.doesNotMatch(json + run.stdout + run.stderr, /private-output/)
    const report = JSON.parse(json)
    assert.equal(report.status, 'failed')
    assert.equal(report.runs[0].exit_code, 7)
    assert.deepEqual(report.errors, [{ kind: 'failed' }, { kind: 'timeout' }])
    assert.match(invoke().stderr, /overwrite/)
    assert.match(invoke('--report-dir', '../outside').stderr, /路径越界/)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
