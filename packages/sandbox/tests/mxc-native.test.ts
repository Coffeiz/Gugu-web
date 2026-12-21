import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { macosShell } from '../dist/macos/shell.js'

// 先构建 @gugu/sandbox，再用 GUGU_MXC_NATIVE_TEST=1 在真实宿主上执行。
test('MXC 原生执行隔离和进程回收', {
  skip: process.env.GUGU_MXC_NATIVE_TEST !== '1' || process.platform !== 'darwin',
}, async t => {
  const executor = await macosShell.createExecutor()
  const root = await realpath(await mkdtemp(join(tmpdir(), 'gugu-native-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  const cwd = join(root, 'work')
  await mkdir(cwd)
  await writeFile(join(root, 'private'), 'private')
  const run = (script: string, timeoutMs = 5000, signal?: AbortSignal) => executor.execute({
    requestId: 'native-test', backend: executor.id, confirmed: true, cwd,
    command: macosShell.command(script), timeoutMs, maxOutputBytes: 65536,
    readonlyPaths: [],
    readwritePaths: [cwd], environment: { PATH: '/usr/bin:/bin' },
  }, signal)
  await t.test('工作目录可写且标准流分离', async () => {
    const result = await run('printf ok > result && printf out && printf err >&2')
    assert.deepEqual(result, { stdout: 'out', stderr: 'err', exitCode: 0, timedOut: false })
    assert.equal(await readFile(join(cwd, 'result'), 'utf8'), 'ok')
  })
  await t.test('不能读取未授权的相邻文件', async () => {
    const result = await run('cat ../private')
    assert.notEqual(result.exitCode, 0)
    assert.equal(result.stdout, '')
  })
  await t.test('超时终止', async () => {
    assert.equal((await run('exec sleep 5', 300)).timedOut, true)
  })
  await t.test('取消执行', async () => {
    await assert.rejects(run('exec sleep 5', 5000, AbortSignal.timeout(300)), { code: 'cancelled' })
  })
})
