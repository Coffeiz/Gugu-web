#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { root } from './test-metadata.ts'

const ts = createRequire(path.join(root, 'apps/web-host/package.json'))('typescript')
const groups = new Map()
const tests = path.join(root, 'apps/web-host/tests')
for (const file of fs.readdirSync(tests, { encoding: 'utf8', recursive: true }).sort()) {
  if (!file.endsWith('.ts')) continue
  const text = fs.readFileSync(path.join(tests, file), 'utf8')
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false)
  for (const node of source.statements) {
    if (!ts.isFunctionDeclaration(node) || !node.name || !node.body || node.body.statements.length < 2) continue
    const key = node.body.getText(source)
    const records = groups.get(key) || []
    records.push(`${file} · ${node.name.text}`)
    groups.set(key, records)
  }
}
const lines = ['# WebHost 测试辅助函数', '', '下列函数体完全相同。抽取前仍需核对依赖、授权边界和状态生命周期。', '']
for (const records of groups.values()) {
  if (records.length > 1) lines.push('- ' + records.join('、'))
}
const out = path.join(root, '.test-reports')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'helpers.md'), lines.join('\n') + '\n')
