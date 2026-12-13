#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { root, hasExplicitSkip, testPattern } from './test-metadata.mjs'

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
  cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
}).split('\0').filter(file => file && fs.existsSync(path.join(root, file)))

const testLike = files.filter(file => testPattern.test(file) || /\/check-[^/]+\.mjs$/.test(file))

const known = file => (
  /^packages\/(?:acp|core|email|fs|gateway|sandbox)\/tests\/.+\.test\.(ts|mjs)$/.test(file)
  || /^packages\/charts\/test\/.+\.test\.mjs$/.test(file)
  || /^packages\/loopscope\/trace\.test\.js$/.test(file)
  || /^apps\/(web-host|desktop)\/tests\/.+\.test\.ts$/.test(file)
  || /^scripts\/(release|licenses)\/.+\.test\.mjs$/.test(file)
  || /^scripts\/quality\/test_[^/]+\.py$/.test(file)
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
  /^apps\/(?:desktop|web-host)\/scripts\/(diagnostics|benchmarks|smoke|checks)\/(test_[^/]+\.py|[^/]+_test\.py|[^/]+\.(test|spec)\.(ts|js))$/.test(file),
)
const unknown = testLike.filter(file =>
  !known(file) && !misplacedFrontendTests.includes(file) && !misplacedActiveScripts.includes(file),
)
const skipFiles = testLike.filter(file => hasExplicitSkip(fs.readFileSync(path.join(root, file), 'utf8')))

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
