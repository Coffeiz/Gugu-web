import { spawnSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync } from 'node:fs'

export function distribute(files: string[], isolated: string[], count: number, weight: (file: string) => number) {
  if (!Number.isInteger(count) || count < 1) throw Error('分片数量无效')
  const remaining = new Set(files)
  if (remaining.size !== files.length) throw Error('测试文件重复')
  for (const file of isolated) if (!remaining.delete(file)) throw Error('独立测试失效或重复 ' + file)
  const groups = Array.from({ length: count }, () => ({ files: [] as string[], cost: 0 }))
  const entries = [...remaining].sort().map(file => ({ file, cost: weight(file) }))
  for (const entry of entries.sort((a, b) => b.cost - a.cost)) {
    const group = groups.reduce((a, b) => a.cost <= b.cost ? a : b)
    group.files.push(entry.file)
    group.cost += entry.cost
  }
  return [isolated, ...groups.map(group => group.files.sort())]
}

if (import.meta.main) {
  const root = new URL('../../apps/web-host/', import.meta.url)
  const files = globSync('**/*.test.ts', { cwd: new URL('tests/', root) })
  const isolated = JSON.parse(readFileSync(new URL('isolated.json', import.meta.url), 'utf8'))
  const [index, total] = process.argv.slice(2).map(Number)
  // 慢文件按历史整秒估算，其他文件按启动成本和文件大小估算。
  const timings = JSON.parse(readFileSync(process.env.CI_TIMINGS || new URL('weights.json', import.meta.url), 'utf8'))
  const groups = distribute(files, isolated, total, file =>
    timings[file] ?? 900 + Math.min(3000, readFileSync(new URL('tests/' + file, root)).length / 10))
  const selected = groups[index]
  if (!selected?.length) throw Error('分片为空或编号无效')
  console.log('测试文件总数及各组数量', files.length, groups.map(g => g.length))
  const result = spawnSync(process.execPath, [
    '--import', 'tsx', '--test', '--test-timeout=120000', '--test-concurrency=' + (index ? 1 : 4),
    '--test-reporter=spec', '--test-reporter-destination=stdout',
    '--test-reporter=../../scripts/ci/timing.ts', '--test-reporter-destination=timings.json',
    ...selected.map(file => 'tests/' + file),
  ], { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
  const report = JSON.parse(readFileSync(new URL('timings.json', root), 'utf8'))
  if (Object.keys(report).length !== selected.length || selected.some(file => !Object.hasOwn(report, file))) throw Error('实际执行的测试文件数与清单不符')
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
    '### WebHost 最慢文件（毫秒）\n' + Object.keys(report).sort((a,b) => report[b]-report[a]).slice(0,10)
      .map(f => '- ' + f + ' ' + report[f]).join('\n') + '\n')
}
