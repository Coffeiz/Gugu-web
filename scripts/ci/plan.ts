import { execFileSync } from 'node:child_process'
import { appendFileSync, globSync, readFileSync } from 'node:fs'

export const targets = ['quality','core','webhost','desktop','ui','runtime','e2e','loopscope','docker']
const desktopArtifacts = new Map([['quick', 'none'], ['full', 'directory'], ['package', 'installers']])
const hosts = ['core','webhost','desktop','e2e','docker']
const roots: Record<string,string[]> = {
  'apps/ui': ['ui','desktop','e2e','docker'],
  'apps/desktop': ['desktop'],
  'apps/web-host': ['webhost','core','e2e','docker'],
  'loopscope': ['loopscope'],
}

export function consumers() {
  const graph = new Map<string,string[]>()
  const manifests = globSync(['apps/*/package.json','packages/*/package.json'])
    .map(file => ({ root: file.slice(0,-13), ...JSON.parse(readFileSync(file,'utf8')) }))
  for (const pkg of manifests) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies }
    graph.set(pkg.root, manifests.filter(p => p.name in deps).map(p => p.root))
  }
  return graph
}

export function plan(mode: string, changes: string[], graph = consumers()) {
  const desktopArtifact = desktopArtifacts.get(mode)
  if (!desktopArtifact) throw Error('未知 CI 类型')
  const selected = new Set(['quality'])
  let runAll = mode !== 'quick' || !changes.length
  const seen = new Set<string>()
  function visit(root: string) {
    if (seen.has(root)) return
    seen.add(root)
    for (const job of roots[root] ?? hosts) selected.add(job)
    if (root === 'packages/loopscope') selected.add('loopscope')
    for (const [consumer, deps] of graph) if (deps.includes(root)) visit(consumer)
  }
  for (const path of changes) {
    if (/^(docs\/|agentskills\/|\.changeset\/|[^/]+\.md$)/.test(path)) continue
    if (/^(apps\/desktop\/(native\/|scripts\/|assets\/|resources\/|electron-builder|package.json|src\/main\/platform\/updater\/)|packages\/(sandbox|desktop-contracts|updater)\/|.*\/package\.json$)/.test(path)) runAll = true
    if (path === '.runtime-version') {
      for (const key of ['runtime','ui','e2e','desktop','docker']) selected.add(key)
    } else if (path.startsWith('loopscope/')) visit('loopscope')
    else if (/^(Dockerfile|\.dockerignore|scripts\/release\/)/.test(path)) selected.add('docker')
    else {
      const root = path.split('/').slice(0,2).join('/')
      if (graph.has(root)) visit(root)
      else runAll = true
    }
  }
  const jobs = runAll ? targets : [...selected]
  return { mode, jobs, desktopArtifact }
}

export function verify(expected: string[], results: Record<string,{result:string}>) {
  return results.plan?.result === 'success' && targets.every(name =>
    results[name]?.result === (expected.includes(name) ? 'success' : 'skipped'))
}

if (import.meta.main) {
  if (process.argv[2] === 'verify') {
    const results = JSON.parse(process.env.RESULTS!)
    const expected = JSON.parse(process.env.JOBS!)
    if (process.env.MODE !== 'quick' && !targets.every(t => expected.includes(t))) throw Error('全量计划不完整')
    if (!verify(expected,results)) throw Error('任务结果与计划不符')
  } else {
    const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32*1024*1024 })
    let changes: string[] = []
    try {
      const start = git('merge-base','HEAD','--',process.env.BASE || 'origin/main').trim()
      changes = git('diff','--no-renames','--name-only','-z',start,'HEAD').split('\0').filter(Boolean)
    } catch { console.warn('基线不可用，执行全部测试') }
    const result = plan(process.env.MODE || 'full', changes)
    console.log(result)
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT,
      'jobs=' + JSON.stringify(result.jobs) + '\ndesktop_artifact=' + result.desktopArtifact + '\n')
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      '### ' + result.mode + ' · ' + changes.length + ' 个变更文件\n' + result.jobs.join(' · ') +
      '\n\n桌面制品 ' + result.desktopArtifact + '\n')
  }
}
