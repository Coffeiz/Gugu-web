import { readPreState } from '@changesets/pre'
import { fileURLToPath } from 'node:url'
import { archive, languages, parseLog, releaseNotes, validateNotes } from './changelog.ts'
import { checkRelease, validate } from './version.ts'
import { applyReleasePlan } from '@changesets/apply-release-plan'
import { assembleReleasePlan } from '@changesets/assemble-release-plan'
import { readConfig } from '@changesets/config'
import { readChangesets } from '@changesets/read'
import { getPackages } from '@manypkg/get-packages'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

type Change = Awaited<ReturnType<typeof readChangesets>>[number]

export function renderNotes(changes: Pick<Change, 'id' | 'summary'>[]) {
  const sections = languages[0].map(() => [] as string[][])
  for (const { id, summary } of changes) {
    for (const line of summary.trim().split(/\r?\n/).filter(Boolean)) {
      const [category, en, zh, ...extra] = line.split('|').map(value => value.trim())
      const index = languages[0].findIndex(name => category === '- ' + name)
      if (index < 1 || !en || !zh || extra.length || !/[a-z]/i.test(en) || !/\p{Script=Han}/u.test(zh)
        || en.match(/^\[[^\]]+\]/)?.[0] !== zh.match(/^\[[^\]]+\]/)?.[0]) {
        throw Error(id + '：请填写 - 分类 | English | 中文，平台标记须一致')
      }
      sections[index]!.push([en, zh])
    }
  }
  const body = languages.map((labels, lang) => [
    '### ' + labels[0],
    ...sections.flatMap((items, i) => items.length
      ? ['#### ' + labels[i], items.map(pair => '- ' + pair[lang]).join('\n')]
      : []),
  ].join('\n\n')).join('\n\n')
  validateNotes(body)
  return body
}

async function loadPlan(directory: string, names: string[]) {
  const packages = await getPackages(directory)
  const { config, errors } = await readConfig(directory, packages)
  if (errors) throw Error(errors.join('\n'))
  if (config.changelog || !config.privatePackages.version || config.ignore.some(name => names.includes(name))) {
    throw Error('Changesets 必须管理私有应用版本，关闭分包日志并保留所有应用')
  }
  const changes = await readChangesets(directory)
  for (const change of changes) {
    if (!change.releases.length || change.releases.some(r => !names.includes(r.name) || !['major', 'minor', 'patch'].includes(r.type))) {
      throw Error(change.id + '：请指定发布应用和 major、minor 或 patch')
    }
    renderNotes([change])
  }
  return { packages, config, changes }
}

const products = ['@gugu/desktop', '@gugu/web-host', '@gugu/ui']

export async function prepare(directory: string, target?: string, write = false,
  date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' })) {
  const current = checkRelease(directory)
  const { packages, config, changes } = await loadPlan(directory, products)
  if (config.fixed.length !== 1 || config.fixed[0]?.length !== products.length ||
    !products.every(name => config.fixed[0]!.includes(name)) || config.linked.length) {
    throw Error('Desktop、Web Host 和 UI 必须在同一个 fixed 组')
  }
  const pre = await readPreState(directory)
  if (pre && (!['beta', 'rc'].includes(pre.tag) || !['pre', 'exit'].includes(pre.mode))) throw Error('预发布配置有误')
  if (!pre && (current.version.includes('-') || changes.some(c => c.id.startsWith('pre/')))) {
    throw Error('缺少预发布状态，请恢复 .changeset/pre.json，用 changeset pre exit 转正式版')
  }
  const ids = new Set(changes.map(c => c.id))
  if (changes.some(c => ids.has('pre/' + c.id))) throw Error('预发布条目重名')
  const plan = assembleReleasePlan(changes, packages, config, pre)
  const path = join(directory, 'CHANGELOG.md')
  const text = readFileSync(path, 'utf8')
  const latest = parseLog(text).releases.keys().next().value
  if (latest && latest !== current.version) throw Error('最新归档与产品版本不一致')
  if (!plan.releases.length) {
    if (write || target) throw Error('没有待发布的条目')
    return ''
  }
  const version = plan.releases[0]!.newVersion
  if (plan.releases.length !== products.length || plan.releases.some(r =>
    !products.includes(r.name) || r.newVersion !== version)) throw Error('产品版本计划不一致')
  const releaseTarget = target ?? current.releaseTarget
  validate(version, releaseTarget)
  const notes = renderNotes(plan.changesets)
  const output = archive(text, version, date, notes)
  if (write) {
    const manifest = join(directory, 'package.json')
    const data = JSON.parse(readFileSync(manifest, 'utf8'))
    await applyReleasePlan(plan, packages, config)
    writeFileSync(manifest, JSON.stringify({ ...data, version, releaseTarget }, null, 2) + '\n')
    writeFileSync(path, output)
    checkRelease(directory)
  }
  return 'v' + version + ' · ' + releaseTarget + '\n\n' + notes
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const [action, ...args] = process.argv.slice(2)
  if (action === 'check' && !args.length) {
    const tag = process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME ?? '' : undefined
    const result = checkRelease(root, tag)
    await prepare(root)
    if (tag) releaseNotes(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), result.version)
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'publish_web=' + result.publishWeb + '\n')
    console.log(result)
  } else if (action === 'version') {
    const write = args.at(-1) === '--write'
    if (write) args.pop()
    if (args.length > 1) throw Error('用法：pnpm release:version [both|desktop|web-host] [--write]')
    console.log(write ? '已归档' : '预览', await prepare(root, args[0], write) || '没有待发布的条目')
  } else throw Error('命令无效')
}
