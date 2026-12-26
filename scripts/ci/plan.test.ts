import test from 'node:test'
import assert from 'node:assert/strict'
import { plan, targets, verify } from './plan.ts'
import { distribute } from './webhost.ts'

test('桌面计划只调度一个任务，开发快检、完整验收和发布按需构建', () => {
  for (const [mode, artifact] of Object.entries({ quick: 'none', full: 'directory', package: 'installers' })) {
    const result = plan(mode, ['apps/desktop/src/main/index.ts'])
    assert.equal(result.desktopArtifact, artifact)
    assert.deepEqual(result.jobs.filter(job => job.startsWith('desktop')), ['desktop'])
    if (mode !== 'quick') assert.deepEqual(plan(mode, ['docs/a']).jobs, targets)
  }
  assert.throws(() => plan('invalid', []))
})

test('变更范围不明确时快检扩大回归范围，仍不构建桌面制品', () => {
  for (const files of [[], ['new-area/a'], ['pnpm-lock.yaml'], ['apps/desktop/native/new'], ['apps/desktop/src/main/platform/updater/index.ts']]) {
    const quick = plan('quick', files)
    assert.deepEqual(quick.jobs, targets)
    assert.equal(quick.desktopArtifact, 'none')
  }
})

test('快速检查追踪反向依赖和跨宿主调用，覆盖重命名前后路径', () => {
  assert.deepEqual(plan('quick',['docs/example.md']).jobs,['quality'])
  const graph = new Map([['packages/x',[]],['packages/y',['packages/x']],['apps/ui',['packages/y']]])
  const jobs = plan('quick',['packages/x/src/lib.ts','loopscope/test'],graph).jobs
  for (const job of ['ui','core','desktop','webhost','loopscope','e2e','docker']) assert.ok(jobs.includes(job))
  assert.ok(plan('quick',['.runtime-version']).jobs.includes('runtime'))
})

test('任务缺失、意外跳过、取消或失败均阻止通过', () => {
  const results = Object.fromEntries(['plan',...targets].map(t => [t,{result:'success'}]))
  assert.ok(verify(targets,results))
  for (const result of ['cancelled','skipped','failure']) {
    assert.ok(!verify(targets,{...results,core:{result}}))
  }
  const skipped = { ...results, desktop: { result: 'skipped' } }
  for (const mode of ['quick', 'full', 'package']) {
    assert.ok(!verify(plan(mode, []).jobs, skipped))
    assert.ok(!verify(plan(mode, []).jobs, { ...results, desktop: { result: 'failure' } }))
  }
  const docs = plan('quick', ['docs/a.md']).jobs
  const docsResults = Object.fromEntries(['plan', ...targets].map(name => [
    name, { result: name === 'plan' || docs.includes(name) ? 'success' : 'skipped' },
  ]))
  assert.ok(verify(docs, docsResults))
  assert.ok(!verify(docs, { ...docsResults, desktop: { result: 'success' } }))
  delete results.core
  assert.ok(!verify(targets,results))
})

test('分片确定、无重叠、慢文件分开，未知文件进入隔离服务组', () => {
  const files = ['a','b','c','d','new']
  const groups = distribute(files,['a'],2,f => 'bc'.includes(f) ? 10 : 1)
  assert.deepEqual(groups.flat().sort(),files)
  assert.deepEqual(groups[0],['a'])
  assert.ok(!groups[1].includes('c'))
  assert.deepEqual(groups,distribute(files.reverse(),['a'],2,f => 'bc'.includes(f) ? 10 : 1))
  assert.throws(() => distribute(files,['a','a'],2,()=>1))
  assert.throws(() => distribute(files,['gone'],2,()=>1))
})
