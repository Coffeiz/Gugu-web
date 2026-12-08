#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], {
  encoding: 'utf8',
}).split('\n').filter(file => file && fs.existsSync(path.join(root, file)))

const testLike = files.filter(file =>
  /^packages\/gateway\/tests\/.+\.test\.mjs$/.test(file) ||
  /(^|\/)(test_[^/]+|[^/]+_test)\.py$|\.(test|spec)\.(ts|js)$|\/check-[^/]+\.mjs$/.test(file),
)

const known = file => (
  /^backend\/tests\/.+\.py$/.test(file)
  || /^packages\/(?:acp|core|email|fs|sandbox)\/tests\/.+\.test\.ts$/.test(file)
  || /^packages\/loopscope\/trace\.test\.js$/.test(file)
  || /^compat\/tests\/test_[^/]+\.py$/.test(file)
  || /^packages\/gateway\/tests\/.+\.test\.(ts|mjs)$/.test(file)
  || /^apps\/desktop\/tests\/.+\.test\.ts$/.test(file)
  || /^apps\/web-host\/tests\/.+\.test\.ts$/.test(file)
  || /^backend\/test_[^/]+\.py$/.test(file)
  || /^scripts\/release\/test_[^/]+\.py$/.test(file)
  || /^scripts\/quality\/test_[^/]+\.py$/.test(file)
  || /^scripts\/licenses\/tests\/test_[^/]+\.py$/.test(file)
  || /^backend\/ts\/.+\.test\.ts$/.test(file)
  || /^loopscope\/backend\/tests\/test_[^/]+\.py$/.test(file)
  || /^loopscope\/.+\.test\.ts$/.test(file)
  || /^apps\/ui\/tests\/.+\.(test|spec)\.ts$/.test(file)
  || /^apps\/ui\/e2e\/[^/]+\.spec\.ts$/.test(file)
  || /^apps\/ui\/scripts\/check-[^/]+\.mjs$/.test(file)
  || /^scripts\/licenses\/check-[^/]+\.mjs$/.test(file)
  || /^scripts\/tests\/.+\.mjs$/.test(file)
)

const misplacedFrontendTests = testLike.filter(file =>
  /^apps\/ui\/(src|test)\/.+\.(test|spec)\.ts$/.test(file),
)
const misplacedActiveScripts = testLike.filter(file =>
  /^backend\/scripts\/(diagnostics|benchmarks|smoke|checks)\/(test_[^/]+\.py|[^/]+_test\.py|[^/]+\.(test|spec)\.(ts|js))$/.test(file),
)
const unknown = testLike.filter(file =>
  !known(file) && !misplacedFrontendTests.includes(file) && !misplacedActiveScripts.includes(file),
)
const skipFiles = testLike.filter(file => {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/^\s*#.*$/gm, '')
  return /(?:test|it|describe)\.skip\s*\(|pytest\.(?:skip|mark\.skip)|@pytest\.mark\.skip/.test(source)
})

if (misplacedFrontendTests.length) {
  console.error('[测试边界] 前端 Vitest 测试必须位于 apps/ui/tests/：')
  for (const file of misplacedFrontendTests) console.error(`- ${file}`)
  process.exitCode = 1
}

if (misplacedActiveScripts.length) {
  console.error('[测试边界] 主动诊断/基准/冒烟/检查脚本不能使用自动测试命名：')
  for (const file of misplacedActiveScripts) console.error(`- ${file}`)
  process.exitCode = 1
}

if (unknown.length) {
  console.error('[测试边界] 发现未纳入白名单的测试文件：')
  for (const file of unknown) console.error(`- ${file}`)
  process.exitCode = 1
}

console.log(`[测试边界] 已检查 ${testLike.length} 个测试相关文件；未知目录 ${unknown.length} 个；含 skip ${skipFiles.length} 个。`)
if (skipFiles.length) {
  console.warn('[测试边界] 含 skip 的文件（需在测试清单中人工确认）：')
  for (const file of skipFiles) console.warn(`- ${file}`)
}
