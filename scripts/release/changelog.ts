import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const languages = [
  ["What's New", 'New Features', 'Improvements', 'Fixes', 'Contributors', 'Feedback & Issue Reporters'],
  ['更新内容', '新功能', '改进', '修复', '贡献者', '反馈与问题报告'],
] as const

// 每种语言只写有内容的分类，按固定顺序逐项对应。
export function validateNotes(body: string) {
  const blocks = body.trim().split(/^### /m)
  if (blocks[0] || blocks.length !== 3) throw Error('缺少双语正文或存在未归类的更新')
  const counts = languages.map(([title, ...categories], index) => {
    const [intro, ...sections] = blocks[index + 1]!.trim().split(/^#### /m)
    if (intro?.trim() !== title || !sections.length) throw Error('请检查双语标题或未归类的更新：' + title)
    const sizes = categories.map(() => 0)
    let previous = -1
    for (const section of sections) {
      const [name, ...lines] = section.trim().split(/\r?\n/)
      const position = categories.findIndex(category => category === name)
      if (position <= previous) throw Error('分类未知、重复或顺序错误：' + name)
      previous = position
      const items = lines.filter(line => line.trim())
      if (!items.length || items.some(line => !/^- \S/.test(line) || /^- (?:暂无|none|todo|待补充)[.。]?$/i.test(line.trim()))) {
        throw Error('请移除空分类、占位文字或修正列表：' + name)
      }
      sizes[position] = items.length
    }
    return sizes
  })
  if (counts[0]!.join() !== counts[1]!.join()) throw Error('中英文分类及条目数必须对应')
}

// 已发布的历史正文保留原格式。新规范从 1.7.10 之后开始。
export function parseLog(text: string) {
  const [intro, pending, ...history] = text.split(/^## /m)
  const [heading, ...lines] = pending?.split(/\r?\n/) ?? []
  if (heading !== '[Unreleased]') throw Error('缺少 [Unreleased]')
  const draft = lines.join('\n').trim()
  if (draft) throw Error('待发布条目请放到 .changeset/')
  const releases = new Map<string, string>()
  for (const block of history) {
    const [header, ...body] = block.split(/\r?\n/)
    if (header === '[1.7.10] - 2026-11-11') break
    const match = header?.match(/^\[(\d+\.\d+\.\d+(?:-(?:beta|rc)\.\d+)?)\] - (\d{4}-\d{2}-\d{2})$/)
    if (!match || releases.has(match[1]!) || new Date(match[2]!).toISOString().slice(0, 10) !== match[2]) {
      throw Error('版本重复或归档标题有误：' + header)
    }
    const notes = body.join('\n').trim()
    validateNotes(notes)
    releases.set(match[1]!, notes)
  }
  return { intro, history, releases }
}

export function archive(text: string, version: string, date: string, draft: string) {
  const { intro, history } = parseLog(text)
  validateNotes(draft)
  if (history.some(block => block.startsWith('[' + version + '] - '))) throw Error('版本重复')
  const header = '## [' + version + '] - ' + date
  const output = intro + '## [Unreleased]\n\n' + header + '\n\n' + draft + '\n\n'
    + history.map(block => '## ' + block).join('')
  parseLog(output)
  return output
}

export function releaseNotes(text: string, version: string) {
  const body = parseLog(text).releases.get(version)
  if (!body) throw Error('请先归档版本 ' + version)
  return body
}

if (import.meta.main) {
  const path = fileURLToPath(new URL('../../CHANGELOG.md', import.meta.url))
  const text = readFileSync(path, 'utf8')
  const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  if (process.argv.length !== 3 || process.argv[2] !== 'notes') throw Error('用法：pnpm release:notes')
  console.log(releaseNotes(text, version))
}
