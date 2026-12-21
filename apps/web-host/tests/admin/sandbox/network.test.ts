import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import Fastify from 'fastify'
import { registerAdminConfigRoutes } from '../../../src/modules/admin/config.js'
import { createTerminalRuntimeSettingsReader } from '../../../src/modules/terminals/settings.js'

test('仅管理员能切换受控联网，未填上游时使用内置代理', async () => {
  const root = await mkdtemp(join(tmpdir(), 'gugu-network-policy-'))
  const path = join(root, 'override.json')
  const app = Fastify()
  const headers = { authorization: 'synthetic-admin' }
  try {
    await writeFile(path, JSON.stringify({ sandbox: { network_profile: 'none' }, agent: { shell_enabled: true } }))
    const options: Parameters<typeof registerAdminConfigRoutes>[1] = { path, env: {}, async requireAdmin(request, reply) {
      if (request.headers.authorization !== headers.authorization) await reply.code(401).send()
    } }
    registerAdminConfigRoutes(app, options)
    const runtimeUrl = '/api/v1/admin/config'
    const read = createTerminalRuntimeSettingsReader(path, {}, async () => ({ supported: true, proxyEnforcement: true }))
    assert.equal((await read()).networkProfile, 'none')
    assert.equal((await app.inject({ method: 'PATCH', url: runtimeUrl, payload: { patch: { sandbox: { network_profile: 'egress' } } } })).statusCode, 401)
    const quota = 128 * 1024 * 1024
    const patch = (sandbox: Record<string, unknown>) => app.inject({ method: 'PATCH', url: runtimeUrl, headers, payload: { patch: { sandbox } } })
    assert.equal((await patch({ ephemeral_quota_bytes: quota, direct_network_policy: { mode: 'invalid' } })).statusCode, 422)
    assert.equal(JSON.parse(await readFile(path, 'utf8')).sandbox.ephemeral_quota_bytes, undefined)
    assert.equal((await patch({ ephemeral_quota_bytes: quota })).statusCode, 200)
    assert.equal((await patch({ network_profile: 'direct' })).statusCode, 422)
    assert.equal((await patch({ network_profile: 'egress' })).statusCode, 200)
    assert.equal(JSON.parse(await readFile(path, 'utf8')).sandbox.network_profile, 'egress')
    assert.equal((await read()).egressProxyUrl, 'builtin')
    assert.equal((await read()).sandboxReady, true)
    assert.equal((await patch({ network_profile: 'none' })).statusCode, 200)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), {
      sandbox: { network_profile: 'none', ephemeral_quota_bytes: quota },
      agent: { shell_enabled: true },
    })
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
