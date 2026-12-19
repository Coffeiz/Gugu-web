import assert from 'node:assert/strict'
import { test } from 'node:test'
import { discoverRelease, httpsOrigin, isLoopbackHttp, releasePath, scheduleChecks } from '../src/index.ts'

test('预发布接收同号正式版，正式版不查询测试渠道，拒绝错误制品和降级', async () => {
  const channels: string[] = []
  let path = releasePath('linux/amd64', '2.0.0')
  const request: typeof fetch = async (url, init) => {
    assert.equal(init?.credentials, 'omit')
    assert.equal(init?.redirect, 'error')
    const channel = new URL(String(url)).searchParams.get('channel')!
    channels.push(channel)
    return channel === 'beta' ? new Response(null, { status: 204 }) : Response.json({
      channel, platform: 'linux/amd64', product: 'web-host', version: '2.0.0', release_notes: '', published_at: null,
      sha256: 'a'.repeat(64), size: 10, download_url: 'https://files.example.org' + path,
    })
  }
  const check = (current: string) => discoverRelease('https://api.example.org', 'linux/amd64', current, request)
  assert.equal((await check('2.0.0-rc.1'))?.version, '2.0.0')
  assert.equal(await check('2.0.1'), null)
  assert.deepEqual(channels, ['stable', 'beta', 'stable'])
  path = '/other.tar'
  await assert.rejects(check('1.0.0'))
})

test('启动延迟、退避、手动合并、休眠恢复和停止', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const calls: boolean[] = []
  let sleeping = false
  const schedule = scheduleChecks(async silent => {
    calls.push(silent)
    if (calls.length <= 2) throw Error('模拟断网')
  }, () => sleeping)
  async function tick(ms: number) {
    t.mock.timers.tick(ms)
    await new Promise<void>(resolve => setImmediate(resolve))
  }
  await tick(9999)
  assert.equal(calls.length, 0)
  await tick(1)
  await tick(300000)
  await tick(599999)
  assert.deepEqual(calls, [true, true])
  await tick(1)
  await Promise.all([schedule.run(), schedule.run()])
  assert.deepEqual(calls, [true, true, true, false])
  await tick(21600000)
  sleeping = true
  await tick(21600000)
  assert.equal(calls.length, 5)
  sleeping = false
  schedule.wake()
  await tick(0)
  schedule.stop()
  await tick(21600000)
  assert.equal(calls.length, 6)
})

test('ARM64 客户端拒绝误标的 AMD64 或无架构归档', async () => {
  for (const name of ['gugu-web-v2.0.0-linux-amd64.tar', 'gugu-web-v2.0.0.tar']) {
    await assert.rejects(discoverRelease('https://api.example.org', 'linux/arm64', '1.0.0', async () => Response.json({
      channel: 'stable', platform: 'linux/arm64', product: 'web-host', version: '2.0.0',
      release_notes: '', published_at: null, sha256: 'f'.repeat(64), size: 42,
      download_url: 'https://cdn.example.org/releases/v2.0.0/' + name,
    })))
  }
})

test('更新源允许本机回环 HTTP，其余来源仍要求 HTTPS', () => {
  assert.equal(httpsOrigin('https://api.example.org'), 'https://api.example.org')
  assert.equal(httpsOrigin('http://127.0.0.1:9595'), 'http://127.0.0.1:9595')
  assert.equal(httpsOrigin('http://localhost:9595'), 'http://localhost:9595')
  assert.equal(httpsOrigin('http://[::1]:9595'), 'http://[::1]:9595')
  // 非回环的明文来源仍然拒绝。
  assert.throws(() => httpsOrigin('http://api.example.org'), /需要 HTTPS 根地址/)
  assert.throws(() => httpsOrigin('http://192.168.1.10:9595'), /需要 HTTPS 根地址/)
  assert.throws(() => httpsOrigin('http://127.0.0.1.evil.test:9595'), /需要 HTTPS 根地址/)
  // 带凭据或路径的根地址不接受。
  assert.throws(() => httpsOrigin('https://user@api.example.org'), /需要根地址/)
  assert.throws(() => httpsOrigin('https://api.example.org/path'), /需要根地址/)
  assert.equal(isLoopbackHttp('http://127.0.0.1:9595'), true)
  assert.equal(isLoopbackHttp('https://api.example.org'), false)
})

test('本机回环更新源可以完成版本查询', async () => {
  const path = releasePath('linux/amd64', '2.0.0')
  const request: typeof fetch = async (url) => {
    assert.equal(new URL(String(url)).origin, 'http://127.0.0.1:9595')
    return Response.json({
      channel: 'stable', platform: 'linux/amd64', product: 'web-host', version: '2.0.0',
      release_notes: '', published_at: null, sha256: 'a'.repeat(64), size: 10,
      download_url: 'http://127.0.0.1:9595' + path,
    })
  }
  const release = await discoverRelease('http://127.0.0.1:9595', 'linux/amd64', '1.0.0', request)
  assert.equal(release?.version, '2.0.0')
})
