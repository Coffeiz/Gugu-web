#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { testSuites } from '../../packages/core/scripts/test-suites.ts'
import { ciFor, groupFor, hasExplicitSkip, loadMetadata, root, testPattern } from './test-metadata.ts'

const metadata = loadMetadata()
const suites = new Map(testSuites('all').map(item => ['packages/core/' + item.file, item]))
const outputPath = process.argv.slice(2).find(arg => arg.startsWith('--output='))?.slice('--output='.length)

function kindFor(file) {
  if (/\/check-[^/]+\.ts$/.test(file)) return 'static-check'
  if (/^scripts\/tests\/run-.*\.ts$/.test(file)) return 'test-governance'
  if (file.startsWith('apps/ui/e2e/')) return 'playwright'
  if (file.startsWith('scripts/quality/')) return 'quality'
  if (/^(apps\/(desktop|ui)|packages\/(acp|fs|email))\//.test(file)) return 'vitest'
  return 'node-test'
}

function inventoryItem(file) {
  const source = fs.readFileSync(path.join(root, file), 'utf8')
  const info = metadata[file]
  const suite = suites.get(file)
  const kind = kindFor(file)
  const domain = info?.domain || (file.startsWith('loopscope/') ? 'loopscope' : groupFor(file))
  const externalDependency = suite
    ? suite.markers.includes('external_service')
    : kind === 'playwright' || /GUGU_\w*TEST_(?:DATABASE|REDIS|POSTGRES)_URL/.test(source)
  return {
    file, kind, domain,
    owner: info?.owner || file.split('/').slice(0, 2).join('/'),
    ownerReview: info ? '已登记' : '待复核',
    layer: suite?.layer || info?.layer || (kind === 'playwright' ? 'L3' : externalDependency ? 'L2' : 'L1'),
    ci: info?.ci || ciFor(file),
    declaredTestCount: (source.match(/\b(?:test|it)(?:\.\w+)?\s*\(|^\s*def\s+test_\w+/gm) || []).length,
    hasSkip: hasExplicitSkip(source),
    externalDependency,
    productionEntry: info?.productionEntry,
    keyBehavior: info?.keyBehavior,
  }
}

// 包括尚未暂存的新用例，略过工作树已经删除、索引尚未同步的条目。
const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
  cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
}).split('\0')
const items = [...new Set(files)].filter(file =>
  (testPattern.test(file) || /\/check-[^/]+\.ts$|^scripts\/tests\/run-.*\.ts$/.test(file))
  && fs.existsSync(path.join(root, file)),
).sort().map(inventoryItem)

const summary = items.reduce((result, item) => {
  result.files += 1
  result.declaredTests += item.declaredTestCount
  result.byKind[item.kind] = (result.byKind[item.kind] ?? 0) + 1
  result.byLayer[item.layer] = (result.byLayer[item.layer] ?? 0) + 1
  result.byDomain[item.domain] = (result.byDomain[item.domain] ?? 0) + 1
  if (item.hasSkip) result.skipFiles += 1
  if (item.externalDependency) result.externalDependencyFiles += 1
  return result
}, { files: 0, declaredTests: 0, skipFiles: 0, externalDependencyFiles: 0, byKind: {}, byLayer: {}, byDomain: {} })

const output = JSON.stringify({ generatedAt: new Date().toISOString(), summary, items }, null, 2)
if (outputPath) {
  const target = path.resolve(root, outputPath)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, output + '\n')
  console.log(summary)
} else {
  console.log(output)
}
