import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerReleaseDiscovery } from '../src/modules/admin/releases.js'

for (const [arch, platform] of [['x64', 'linux/amd64'], ['arm64', 'linux/arm64']] as const) {
  test(platform + ' 管理员共享版本状态，手动检查立即刷新，普通用户不能触发请求', async t => {
    const app = Fastify()
    t.after(() => app.close())
    let calls = 0
    registerReleaseDiscovery(app, async (req, reply) => {
      if (!req.headers.authorization) return reply.code(403).send()
    }, 'https://api.example.org', async url => {
      calls++
      assert.equal(new URL(String(url)).searchParams.get('platform'), platform)
      if (String(url).includes('channel=beta')) return new Response(null, { status: 204 })
      return Response.json({ product: 'web-host', platform, channel: 'stable', version: '99.0.0',
        download_url: 'https://cdn.example.org/releases/v99.0.0/gugu-web-v99.0.0-' + platform.replace('/', '-') + '.tar',
        size: 120, sha256: 'a'.repeat(64), published_at: null, release_notes: '测试' })
    }, arch)
    const url = '/api/v1/admin/update/release'
    assert.equal((await app.inject(url)).statusCode, 403)
    assert.equal(calls, 0)
    const headers = { authorization: 'test' }
    const first = (await app.inject({ url, headers })).json()
    assert.equal(first.platform, platform)
    assert.equal(first.candidate.version, '99.0.0')
    const count = calls
    await app.inject({ url, headers })
    assert.equal(calls, count)
    await app.inject({ url: url + '?refresh=1', headers })
    assert.equal(calls, count * 2)
  })
}
