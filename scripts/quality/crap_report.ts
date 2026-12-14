import ts from 'typescript'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { resolve, join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { cli, input, root, ui, validate } from './report.ts'

export function score(cc: number, cov: number) {
  const crap = cc ** 2 * (1 - cov) ** 3 + cc
  return { crap, risk: crap >= 30 ? '高' : crap >= 15 ? '中' : '低' }
}
export function ratio(lines: Map<number, number>, start: number, end: number) {
  const counts = [...lines].filter(([n]) => n >= start && n <= end)
  return counts.length ? counts.filter(([, hits]) => hits > 0).length / counts.length : null
}
export function functions(file: string, text: string) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const line = (n: number) => source.getLineAndCharacterOfPosition(n).line + 1
  const rows: { name: string; start: number; end: number; cc: number }[] = []
  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node) && 'body' in node && node.body) {
      let cc = 1
      function count(n: ts.Node) {
        if (ts.isFunctionLike(n)) return
        if (
          ts.isIfStatement(n) ||
          ts.isIterationStatement(n, false) ||
          ts.isCatchClause(n) ||
          ts.isConditionalExpression(n) ||
          ts.isCaseClause(n) ||
          (ts.isBinaryExpression(n) && ['&&', '||', '??'].includes(n.operatorToken.getText(source)))
        )
          cc++
        ts.forEachChild(n, count)
      }
      count(node.body as ts.Node)
      const name = node.name ?? (ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined)
      rows.push({
        name: name && ts.isIdentifier(name) ? name.text : '匿名函数',
        start: line(node.getStart()),
        end: line(node.end),
        cc,
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return rows
}
if (import.meta.main)
  cli('crap', (config, full, execute) => {
    validate(config.scopes)
    const scope = new Map<string, Record<string, string[]>>()
    for (const entry of config.scopes) scope.set(entry.source, entry.function_tests ?? {})
    if (full) {
      scope.clear()
      const { include_dirs, exclude } = config.full_scan.typescript
      for (const dir of include_dirs) {
        input(dir, true)
        for (const file of readdirSync(resolve(root, dir), { recursive: true, encoding: 'utf8' })) {
          const source = dir + '/' + file.replaceAll('\\', '/')
          if (!/\.(?:test|spec|d)\.tsx?$/.test(file) && /\.tsx?$/.test(file) && !exclude.includes(source)) {
            input(source)
            scope.set(source, config.scopes.find((entry) => entry.source === source)?.function_tests ?? {})
          }
        }
      }
    }
    if (!scope.size) throw Error('范围为空')
    const tmp = mkdtempSync(join(tmpdir(), 'gugu-coverage-'))
    try {
      const tests: string[] = full
        ? []
        : config.scopes.flatMap((entry) => entry.tests.map((file) => input(file)))
      const patterns = full
        ? config.full_scan.typescript.include_dirs.map((dir) => input(dir, true) + '/**/*.ts{,x}')
        : [...scope.keys()].map((file) => input(file))
      const run = execute([
        'vitest',
        'run',
        ...tests,
        '--coverage.enabled',
        '--coverage.provider=v8',
        '--coverage.reporter=json',
        '--coverage.reportsDirectory=' + tmp,
        ...patterns.map((pattern) => '--coverage.include=' + pattern),
      ])
      if (run.status !== 'passed') return []
      const coverage = JSON.parse(readFileSync(join(tmp, 'coverage-final.json'), 'utf8'))
      const rows: object[] = []
      const counts = {
        functions_total: 0,
        complexity_hotspots: 0,
        risk_high: 0,
        risk_medium: 0,
        risk_low: 0,
        unknown: 0,
      }
      for (const [source, mapping] of scope) {
        const path = resolve(root, source)
        const record = coverage[path]
        if (!record && !full) throw Error('缺少覆盖率 ' + relative(ui, path))
        const lines = new Map<number, number>()
        for (const id of Object.keys(record?.s ?? {})) {
          const n = record.statementMap[id].start.line
          lines.set(n, Math.max(lines.get(n) ?? 0, record.s[id]))
        }
        for (const f of functions(source, readFileSync(path, 'utf8'))) {
          const cov = ratio(lines, f.start, f.end)
          const risk = cov === null ? null : score(f.cc, cov)
          counts.functions_total++
          if (!risk) counts.unknown++
          else if (risk.risk === '高') {
            counts.risk_high++
            counts.complexity_hotspots++
          } else if (risk.risk === '中') counts.risk_medium++
          else {
            counts.risk_low++
            if (full) continue
          }
          const tests = Object.hasOwn(mapping, f.name) ? mapping[f.name] : []
          rows.push({
            ...f,
            source,
            coverage: cov,
            ...risk,
            tests,
            test_association: tests.length ? 'registered' : 'pending_manual',
          })
        }
      }
      return [{ engine: 'TypeScript AST ' + ts.version, ...counts }, ...rows]
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
