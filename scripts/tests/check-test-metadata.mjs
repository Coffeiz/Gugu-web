#!/usr/bin/env node
import { loadMetadata, testPattern } from './test-metadata.mjs'

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const metadata = loadMetadata()

function git(args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim()
}

let base = process.env.GITHUB_BASE_SHA?.trim()
if (!base) {
  try {
    base = git(['merge-base', 'HEAD', 'origin/main'])
  } catch {
    console.error('[测试元数据] 无法确定比较基线；请提供 GITHUB_BASE_SHA，或准备 origin/main。')
    process.exit(2)
  }
  if (!base) {
    console.error('[测试元数据] merge-base 结果为空；拒绝使用 HEAD 自比较。')
    process.exit(2)
  }
}
// 比较实际工作树，包含暂存与未暂存的新测试，由 Git 区分新增与重命名。
const start = git(['merge-base', 'HEAD', base])
const added = new Set([
  ...git(['diff', '--name-only', '--find-renames', '-l0', '--diff-filter=A', start]).split('\n'),
  ...git(['ls-files', '-o', '--exclude-standard']).split('\n'),
].filter(file => testPattern.test(file) && fs.existsSync(path.join(root, file))))

const required = ['domain', 'layer', 'owner', 'productionEntry', 'keyBehavior', 'ci']
const errors = []
for (const file of added) {
  const item = metadata[file]
  if (!item) {
    errors.push(`${file}: 缺少 docs/testing/metadata 条目`)
    continue
  }
  for (const field of required) {
    if (item[field] === undefined || item[field] === '') errors.push(`${file}: 缺少 ${field}`)
  }
}

if (errors.length) {
  console.error('[测试元数据] 校验失败：')
  for (const error of errors) console.error(`- ${error}`)
  process.exit(1)
}
console.log(`[测试元数据] 通过：基线 ${base}，检查新增测试 ${added.size} 个；要求 domain/layer/owner/productionEntry/keyBehavior/ci。`)
