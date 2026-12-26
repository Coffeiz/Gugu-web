import test from 'node:test'
import assert from 'node:assert/strict'
import { plan, targets, verify } from './plan.ts'
import { distribute } from './webhost.ts'

test('全量与安装包覆盖所有模块，快速模式即使扩大范围也不打包', () => {
  for (const mode of ['full','package']) assert.deepEqual(plan(mode,['docs/a']).jobs,targets)
  assert.ok(plan('package',['docs/a']).installers)
  assert.ok(plan('full',['docs/a']).jobs.includes('desktop_smoke'))
  const quick = plan('quick', ['apps/desktop/src/main/index.ts'])
  assert.ok(quick.jobs.includes('desktop'))
  assert.ok(!quick.jobs.includes('desktop_smoke'))
  for (const files of [[],['new-area/a'],['pnpm-lock.yaml'],['apps/desktop/native/new'],['apps/desktop/src/main/platform/updater/index.ts']]) {
    assert.deepEqual(plan('quick',files).jobs,targets.filter(job => job !== 'desktop_smoke'))
    for (const mode of ['full', 'quick']) assert.equal(plan(mode,files).installers, false)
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
  const skipped = { ...results, desktop_smoke: { result: 'skipped' } }
  assert.ok(verify(plan('quick', []).jobs, skipped))
  assert.ok(!verify(plan('full', []).jobs, skipped))
  assert.ok(!verify(plan('package', []).jobs, { ...results, desktop_smoke: { result: 'failure' } }))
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
