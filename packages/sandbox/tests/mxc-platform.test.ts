import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { shellActivity } from '../dist/activity.js'
import { MxcExecutor } from '../dist/mxc/executor.js'
import { decideMxcPlatformSupport } from '../dist/mxc/platform.js'

test('Linux 不能通过桌面 SDK 选择执行后端', () => {
  assert.equal(decideMxcPlatformSupport('linux', { isSupported: true, availableMethods: ['bubblewrap', 'lxc'] }).supported, false)
})

test('Windows 仅接受通过严格探测的 ProcessContainer', () => {
  assert.equal(decideMxcPlatformSupport('win32', {
    isSupported: true,
    availableMethods: ['processcontainer'],
  }, { tier: 'base-container', needsDaclAugmentation: false }).supported, true)
  assert.equal(decideMxcPlatformSupport('win32', {
    isSupported: true,
    availableMethods: ['processcontainer'],
  }, { tier: 'restricted-token', needsDaclAugmentation: false }).supported, false)
})

test('非 Windows 主机拒绝 ProcessContainer', () => {
  assert.equal(decideMxcPlatformSupport('darwin', {
    isSupported: true,
    availableMethods: ['seatbelt'],
  }).supported, false)
})

test('MXC 输出在执行期间按流通知，通知失败不影响最终结果', async () => {
  const out = new PassThrough(), err = new PassThrough()
  const chunks: string[] = []
  const executor = new MxcExecutor(async () => ({ standardOutput: out, standardError: err, kill() {}, dispose() {},
    async wait() { out.write('alpha'); err.write('beta'); out.end(); err.end(); return { exitCode: 0, timedOut: false } } }))
  const result = await executor.execute({ backend: 'mxc', requestId: 'test', command: 'pwd', cwd: '/tmp', timeoutMs: 1000, maxOutputBytes: 100,
    readonlyPaths: ['/usr'], readwritePaths: ['/tmp'], environment: {}, confirmed: false }, undefined,
  (stream, chunk) => { chunks.push(`${stream}:${Buffer.from(chunk).toString()}`); if (stream === 'stderr') throw new Error('通知失败') })
  assert.deepEqual(chunks, ['stdout:alpha', 'stderr:beta'])
  assert.equal(result.stdout, 'alpha')
  assert.equal(result.stderr, 'beta')
})

test('观察器不能放宽前台输出上限，后台授权截断时保留前缀并标识截断', async () => {
  const policy = { backend: 'mxc', requestId: 'test', command: 'pwd', cwd: '/tmp', timeoutMs: 1000, maxOutputBytes: 3,
    readonlyPaths: ['/usr'], readwritePaths: ['/tmp'], environment: {}, confirmed: false }
  const executor = new MxcExecutor(async () => {
    const out = new PassThrough()
    return { standardOutput: out, standardError: null, kill() {}, dispose() {},
      async wait() { out.end('abcd'); return { exitCode: 0, timedOut: false } } }
  })
  const fail = () => { throw new Error('合成观察失败') }
  await shellActivity.run({ start: fail, output: fail }, async () => {
    await assert.rejects(executor.execute(policy), { code: 'output_limit' })
    const result = await executor.execute({ ...policy, backgroundShell: true })
    assert.equal(result.stdout, 'abc')
    assert.equal(result.truncated, true)
  })
})
