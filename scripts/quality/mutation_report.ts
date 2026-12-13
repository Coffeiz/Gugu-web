import { readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { cli, input, ui, validate } from './report.ts'

const aliases: Record<string, string> = {
  killed: 'killed',
  survived: 'survived',
  timeout: 'timeout',
  error: 'error',
  noco: 'no_coverage',
  nocoverage: 'no_coverage',
  compileerror: 'compile_error',
  runtimeerror: 'error',
  ignored: 'not_checked',
  pending: 'not_checked',
}
export function normalize(status: string) {
  const key = status.trim().toLowerCase().replaceAll('_', '')
  return Object.hasOwn(aliases, key) ? aliases[key] : 'error'
}
export function summary(statuses: string[]) {
  const count = Object.fromEntries([...Object.values(aliases), 'equivalent'].map((key) => [key, 0]))
  for (const status of statuses) count[status]++
  const eligible = count.killed + count.survived
  return {
    ...count,
    eligible,
    mutation_score: eligible ? Number(((100 * count.killed) / eligible).toFixed(2)) : 0,
  }
}
export function verifyScope(config: {
  policy: string
  typescript: { targets: Parameters<typeof validate>[0] }
}) {
  if (config.policy !== 'periodic-manual-no-automatic-ci') throw Error('仅允许手动运行')
  validate(config.typescript.targets)
}
if (import.meta.main)
  cli('mutation', (config, _, execute) => {
    verifyScope(config)
    const { targets, equivalent_mutants } = config.typescript
    const path = resolve(ui, '.stryker-report/mutation.json')
    const start = Date.now()
    const result = execute(['stryker', 'run', 'stryker.config.mjs'])
    if (result.status !== 'passed') return []
    if (statSync(path).mtimeMs + 1 < start) throw Error('未生成新变异报告')
    const files = JSON.parse(readFileSync(path, 'utf8')).files
    const rows: { id: string; source: string; line: number; mutator: string; status: string }[] = []
    for (const { source } of targets) {
      const file = Object.keys(files).find((name) => resolve(ui, name) === resolve(ui, input(source)))
      if (!file) throw Error('缺少变异目标')
      for (const m of files[file].mutants)
        rows.push({
          id: String(m.id),
          source,
          line: m.location.start.line,
          mutator: m.mutatorName,
          status: equivalent_mutants.includes(String(m.id)) ? 'equivalent' : normalize(String(m.status)),
        })
    }
    if (!rows.length) throw Error('没有变异结果')
    const counts = summary(rows.map((row) => row.status))
    if (rows.some((row) => row.status === 'not_checked')) result.status = 'failed'
    return [counts, ...rows]
  })
