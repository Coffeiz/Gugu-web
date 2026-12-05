import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:net'
import test from 'node:test'
import Fastify from 'fastify'
import { registerAdminConfigRoutes } from '../../../src/modules/admin/config.js'

test('Node Admin 配置说明数据库 schema 由部署迁移管理，保留 Python 配置字段契约', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-config-capability-'))
  const path = join(root, 'override.json')
  await writeFile(path, JSON.stringify({ smtp: { host: 'mail.synthetic.invalid' } }))
  const app = Fastify()
  registerAdminConfigRoutes(app, { path, env: { GUGU_WEBUI_DATABASE_URL: 'postgresql://synthetic:secret@db.synthetic.invalid/gugu' }, requireAdmin: async () => {} })
  try {
    const response = await app.inject({ url: '/api/v1/admin/config' })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.deepEqual(body.capabilities, { database_schema_managed_externally: true })
    assert.equal(body.data.smtp.host, 'mail.synthetic.invalid')
    assert.equal(body.data.db.password, '****')
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('Node 2.0 Admin 连接测试拒绝已退役的 OSS 类型且不回显提交字段', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-config-connection-'))
  const path = join(root, 'override.json')
  await writeFile(path, '{}')
  const app = Fastify()
  registerAdminConfigRoutes(app, { path, env: {}, requireAdmin: async () => {} })
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/config/test-connection',
      payload: {
        type: 'oss',
        oss: { endpoint: 'storage.synthetic.invalid', access_key_secret: 'synthetic-secret' },
      },
    })
    assert.equal(response.statusCode, 400)
    assert.deepEqual(response.json(), {
      ok: false,
      message: 'Node 2.0 仅支持测试 PostgreSQL 和 Redis 连接',
    })
    assert.equal(response.body.includes('synthetic-secret'), false)
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('Node Redis 连通测试保留 Python 的 PONG 成功提示', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-config-redis-'))
  const path = join(root, 'override.json')
  await writeFile(path, '{}')
  const commands: string[] = []
  const redis = createServer((socket) => {
    socket.on('data', (data) => {
      commands.push(data.toString())
      socket.write('+PONG\r\n')
    })
  })
  await new Promise<void>((resolve) => redis.listen(0, '127.0.0.1', resolve))
  const address = redis.address()
  assert.ok(address && typeof address !== 'string')
  const app = Fastify()
  registerAdminConfigRoutes(app, { path, env: {}, requireAdmin: async () => {} })
  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/admin/config/test-connection',
      payload: { type: 'redis', redis: { host: '127.0.0.1', port: address.port } },
    })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(response.json(), { ok: true, message: 'PONG — 连接正常' })
    assert.match(commands[0] ?? '', /PING/)
  } finally {
    await app.close()
    await new Promise<void>((resolve, reject) => redis.close((error) => error ? reject(error) : resolve()))
    await rm(root, { recursive: true, force: true })
  }
})

test('系统 Shell 开关保存后可重新读取，其他 Agent 字段拒绝写入', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-system-shell-'))
  const path = join(root, 'override.json')
  await writeFile(path, JSON.stringify({ agent: { shell_enabled: false, worker_concurrency: 3 } }))
  const app = Fastify()
  const env = { AGENT__SHELL_SYSTEM_ENABLED: 'true' }
  registerAdminConfigRoutes(app, { path, env, requireAdmin: async () => {} })
  const url = '/api/v1/admin/config'
  try {
    for (const enabled of [false, true]) {
      const saved = await app.inject({ method: 'PATCH', url, payload: { patch: { agent: { shell_system_enabled: enabled } } } })
      assert.equal(saved.statusCode, 200)
      assert.equal(saved.json().restart_required, false)
      const read = await app.inject({ url })
      assert.deepEqual(read.json().data.agent, { shell_system_enabled: enabled })
    }
    for (const agent of [{ shell_system_enabled: 'false' }, { shell_system_enabled: false, shell_enabled: true }]) {
      assert.equal((await app.inject({ method: 'PATCH', url, payload: { patch: { agent } } })).statusCode, 400)
    }
    const persisted = JSON.parse(await readFile(path, 'utf8'))
    assert.deepEqual(persisted.agent, { shell_enabled: false, worker_concurrency: 3, shell_system_enabled: true })
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})

test('管理配置仅公开和保存搜索限额，保留桌面限额原值', async () => {
  const root = await mkdtemp(join(tmpdir(), 'admin-search-limit-'))
  const path = join(root, 'override.json')
  const original = { default_token_limit_6h: 1000, default_token_limit_weekly: 5000, default_search_limit_daily: 25 }
  await writeFile(path, JSON.stringify({ quota: original }))
  const app = Fastify()
  registerAdminConfigRoutes(app, { path, env: {}, requireAdmin: async () => {} })
  const url = '/api/v1/admin/config'
  try {
    assert.deepEqual((await app.inject({ url })).json().data.quota, { default_search_limit_daily: 25 })
    const rejected = await app.inject({ method: 'PATCH', url, payload: { patch: {
      quota: { default_token_limit_6h: 42, default_search_limit_daily: 15 },
    } } })
    assert.equal(rejected.statusCode, 422)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).quota, original)
    const saved = await app.inject({ method: 'PATCH', url, payload: { patch: { quota: { default_search_limit_daily: 15 } } } })
    assert.equal(saved.statusCode, 200)
    assert.deepEqual(JSON.parse(await readFile(path, 'utf8')).quota, { ...original, default_search_limit_daily: 15 })
  } finally {
    await app.close()
    await rm(root, { recursive: true, force: true })
  }
})
