import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { normalize, summary, verifyScope } from './mutation_report.ts'

test('变异分数只计算检出和存活，超时、编译失败、无覆盖与等价分别统计', () => {
  const statuses = [
    'Killed',
    'Killed',
    'Survived',
    'Timeout',
    'CompileError',
    'NoCoverage',
    'Ignored',
    'RuntimeError',
  ].map(normalize)
  assert.deepEqual(summary([...statuses, 'equivalent']), {
    killed: 2,
    survived: 1,
    timeout: 1,
    error: 1,
    compile_error: 1,
    no_coverage: 1,
    equivalent: 1,
    not_checked: 1,
    eligible: 3,
    mutation_score: 66.67,
  })
  assert.equal(summary([]).mutation_score, 0)
})
test('变异范围有效且只允许手动执行', () => {
  const config = JSON.parse(readFileSync(new URL('./mutation_scope.json', import.meta.url), 'utf8'))
  verifyScope(config)
  assert.throws(() => verifyScope({ ...config, policy: 'automatic' }))
})
