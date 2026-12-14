import { lstatSync, existsSync, realpathSync, readFileSync, mkdirSync, writeFileSync, statSync } from 'node:fs'
import { resolve, relative, isAbsolute, dirname, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { parseArgs } from 'node:util'

export const root = resolve(import.meta.dirname, '../..')
export const ui = resolve(root, 'apps/ui')
export function inside(base: string, path: string) {
  const target = resolve(base, path)
  for (let cursor = target; ; cursor = dirname(cursor)) {
    const diff = relative(base, cursor)
    if (diff === '..' || diff.startsWith('..' + sep) || isAbsolute(diff)) throw Error('路径越界')
    if (lstatSync(cursor, { throwIfNoEntry: false })) {
      if (realpathSync(cursor) !== cursor) throw Error('路径不允许符号链接')
      return target
    }
    if (cursor === base) throw Error('目录不存在')
  }
}
export function input(file: string, directory = false) {
  if (!file || isAbsolute(file) || file.split(/[\\/]/).includes('..')) throw Error('需要仓库内相对路径')
  const path = inside(ui, resolve(root, file))
  if (!existsSync(path) || !(directory ? statSync(path).isDirectory() : statSync(path).isFile()))
    throw Error('范围文件不存在')
  return relative(ui, path).split(sep).join('/')
}
export function validate(
  targets: { source: string; tests: string[]; function_tests?: Record<string, string[]> }[],
) {
  if (!targets?.length) throw Error('范围为空')
  for (const entry of targets) {
    input(entry.source)
    if (!entry.tests?.length) throw Error('测试范围为空')
    for (const test of entry.tests) input(test)
    for (const tests of Object.values(entry.function_tests ?? {}))
      if (tests.some((file) => !entry.tests.includes(file))) throw Error('函数测试未登记')
  }
}
export function run(args: string[], timeout = 1800000) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/api.?key|token|secret|password|credential|database|postgres|redis|minimax|openai|deepseek|anthropic|qq|wechat|feishu|byok|chat.?id/i.test(
          key,
        ),
    ),
  )
  const start = Date.now()
  const [tool, ...params] = args
  const executable = resolve(
    ui,
    'node_modules',
    tool === 'vitest' ? 'vitest/vitest.mjs' : '@stryker-mutator/core/bin/stryker.js',
  )
  const result = spawnSync(process.execPath, [executable, ...params], {
    cwd: ui,
    timeout,
    env,
    stdio: 'ignore',
  })
  return {
    status:
      (result.error as NodeJS.ErrnoException)?.code === 'ETIMEDOUT'
        ? 'timeout'
        : result.error
          ? 'error'
          : result.status === 0
            ? 'passed'
            : 'failed',
    exit_code: result.status,
    duration_ms: Date.now() - start,
  }
}
const sensitiveKeys = new Set([
  'accesstoken',
  'apikey',
  'attachment',
  'attachmentcontent',
  'authorization',
  'chatcontent',
  'chatid',
  'content',
  'cookie',
  'email',
  'message',
  'messagecontent',
  'messages',
  'password',
  'privatekey',
  'prompt',
  'prompttext',
  'rawoutput',
  'rawpath',
  'refreshtoken',
  'secret',
  'stderr',
  'stdout',
  'token',
  'tokenvalue',
  'userid',
  'useridentifier',
  'username',
  'username',
])
export function assertSafeReport(json: string) {
  JSON.parse(json, (key, value) => {
    if (
      sensitiveKeys.has(key.toLowerCase().replace(/[_-]/g, '')) ||
      (typeof value === 'string' && value.includes(root))
    )
      throw Error('报告含敏感字段')
    return value
  })
}
export function cli(
  kind: 'crap' | 'mutation',
  analyze: (config: ReturnType<typeof JSON.parse>, full: boolean, execute: typeof run) => object[],
) {
  const { values: v } = parseArgs({
    options: {
      language: { type: 'string' },
      date: { type: 'string' },
      full: { type: 'boolean' },
      overwrite: { type: 'boolean' },
      'scope-file': { type: 'string' },
      'report-dir': { type: 'string' },
    },
  })
  const date = v.date ?? new Date().toLocaleDateString('sv-SE')
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !['typescript', kind === 'crap' ? 'all' : 'typescript'].includes(v.language ?? 'typescript') ||
    (kind === 'mutation' && v.full)
  )
    throw Error('日期、语言或模式无效')
  const folder = inside(resolve(root, 'docs/reports'), resolve(root, v['report-dir'] ?? 'docs/reports'))
  const title = kind === 'mutation' ? 'MUTATION-PHASE2' : v.full ? 'CRAP-FULL' : 'CRAP-PHASE0-1'
  const stem = resolve(folder, date + '-VERIFY-PRD-TEST-2-' + title)
  for (const ext of ['.json', '.md']) {
    const target = inside(resolve(root, 'docs/reports'), stem + ext)
    if (existsSync(target) && !v.overwrite) throw Error('报告已存在，请显式指定 --overwrite')
  }
  const config = JSON.parse(
    readFileSync(v['scope-file'] ?? resolve(import.meta.dirname, kind + '_scope.json'), 'utf8'),
  )
  const runs: ReturnType<typeof run>[] = []
  const [summary = {}, ...records] = analyze(config, !!v.full, (args, timeout) => {
    const result = run(args, timeout)
    runs.push(result)
    return result
  })
  const errors = runs.filter((r) => r.status !== 'passed').map((r) => ({ kind: r.status }))
  const status = errors.length ? 'failed' : 'passed'
  const report = {
    date,
    status,
    runs,
    errors,
    ...(kind === 'crap'
      ? { mode: v.full ? 'full' : 'targeted', summary, items: records }
      : { languages: { typescript: { run: runs[0], summary, mutants: records } } }),
  }
  const json = JSON.stringify(report, null, 2)
  assertSafeReport(json)
  mkdirSync(folder, { recursive: true })
  const flag = v.overwrite ? 'w' : 'wx'
  writeFileSync(stem + '.json', json + '\n', { flag })
  const rows = [summary, ...records].map((row) =>
    Object.entries(row)
      .map(([k, v]) => k + '=' + JSON.stringify(v))
      .join(' · '),
  )
  writeFileSync(stem + '.md', ['# ' + title + ' ' + date, '状态：' + status, ...rows].join('\n\n') + '\n', {
    flag,
  })
  if (errors.length) process.exitCode = 1
}
