import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createApp } from '../../../../src/app.js'

test('生产 createApp 经 Admin guard 公布 schema 由部署迁移管理', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-config-host-'))
  const path = join(root, 'override.json')
  await writeFile(path, JSON.stringify({ smtp: { host: 'mail.synthetic.invalid' } }))
  const app = createApp({
    appName: '合成应用', isReady: async () => true,
    adminAuth: {
      registerRoutes() {}, async verifyAdmin() { return true },
      async requireAdmin(request, reply) {
        if (request.headers.authorization !== 'test-admin') return reply.code(401).send({ detail: '管理员认证失败' })
      },
    },
    adminConfig: {
      path,
      env: { GUGU_WEBUI_DATABASE_URL: 'postgresql://synthetic:secret@db.synthetic.invalid/gugu',
        CREDENTIALS_MASTER_KEY: 'synthetic-image-preset-test-credential-key' },
    },
  })
  try {
    assert.equal((await app.inject({ url: '/api/v1/admin/config' })).statusCode, 401)
    const response = await app.inject({ url: '/api/v1/admin/config', headers: { authorization: 'test-admin' } })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json().capabilities, { database_schema_managed_externally: true })
    assert.equal(response.json().data.db.password, '****')
    assert.equal(response.json().data.smtp.host, 'mail.synthetic.invalid')
    const headers = { authorization: 'test-admin' }
    const presets = '/api/v1/admin/agent/image-presets'
    const draft = { provider: 'minimax', base_url: 'https://api.minimax.cn', model: 'MiniMax-H3-Image', api_key: 'synthetic-regional-key' }
    assert.equal((await app.inject({ url: presets })).statusCode, 401)
    const created = (await app.inject({ method: 'POST', url: presets, headers, payload: draft })).json()
    const id = created.items[0].id
    assert.equal(created.active_id, null)
    assert.equal(created.items[0].has_api_key, true)
    assert.doesNotMatch(JSON.stringify(created), /synthetic-regional-key|ciphertext|encryptedDataKey/)
    assert.equal((await app.inject({ method: 'PUT', url: presets + '/' + id, headers, payload: {
      ...draft, base_url: 'https://api.minimax.io', api_key: '',
    } })).statusCode, 422)
    const invalidProbe = await app.inject({ method: 'POST', url: presets + '/test', headers, payload: {
      preset_id: id, provider: 'minimax', model: 'MiniMax-H3-Image', base_url: 'https://api.minimax.io', api_key: '',
    } })
    assert.equal(invalidProbe.statusCode, 422)
    const second = (await app.inject({ method: 'POST', url: presets, headers, payload: {
      ...draft, base_url: 'https://api.minimax.io', api_key: 'synthetic-overseas-key',
    } })).json()
    assert.equal(second.items.length, 2)
    const overseas = second.items[1].id
    for (const selected of [id, overseas]) {
      const response = await app.inject({ method: 'POST', url: presets + '/' + selected + '/activate', headers })
      assert.equal(response.json().active_id, selected)
    }
    const removed = (await app.inject({ method: 'DELETE', url: presets + '/' + overseas, headers })).json()
    assert.equal(removed.active_id, null)
    assert.equal(removed.items.length, 1)
    assert.equal((await app.inject({ method: 'POST', url: '/api/v1/admin/config/init-db', headers: { authorization: 'test-admin' } })).statusCode, 404)
    await unlink(path)
    const beforeFirstSave = await app.inject({ url: presets, headers })
    assert.deepEqual(beforeFirstSave.json(), { active_id: null, items: [] })
    const incomplete = await app.inject({ method: 'POST', url: presets, headers, payload: { ...draft, api_key: '' } })
    assert.equal(incomplete.statusCode, 422)
    await assert.rejects(readFile(path), { code: 'ENOENT' })
    const first = await app.inject({ method: 'POST', url: presets, headers, payload: draft })
    assert.equal(first.statusCode, 200)
    const stored = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(stored.image_generation_presets.items.length, 1)
    assert.doesNotMatch(JSON.stringify(stored), /synthetic-regional-key/)
    await unlink(path)
    const firstConfigSave = await app.inject({ method: 'PATCH', url: '/api/v1/admin/config', headers,
      payload: { patch: { agent: { shell_system_enabled: true } } },
    })
    assert.equal(firstConfigSave.statusCode, 200)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), { agent: { shell_system_enabled: true } })
    await writeFile(path, '{broken')
    assert.equal((await app.inject({ method: 'POST', url: presets, headers, payload: draft })).statusCode, 500)
    assert.equal(await readFile(path, 'utf8'), '{broken')
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
