import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import { registerAdminUpdateStatusRoute, resolveAdminUpdateMode } from '../../../src/modules/admin/runtime.js'

test('更新状态需要管理员认证，并明确提示由部署管理器手动更新', async () => {
  const app = Fastify()
  registerAdminUpdateStatusRoute(app, {
    requireAdmin: async (request, reply) => {
      if (request.headers.authorization !== 'admin') return reply.code(401).send({ detail: '未登录' })
    },
    mode: 'standalone',
  })
  try {
    assert.equal((await app.inject({ url: '/api/v1/admin/update/status' })).statusCode, 401)
    const response = await app.inject({ url: '/api/v1/admin/update/status', headers: { authorization: 'admin' } })
    assert.equal(response.statusCode, 200)
    const status = response.json()
    assert.equal(status.enabled, false)
    assert.equal(status.mode, 'standalone')
    assert.equal(status.capability, 'manual')
    assert.equal(status.reason_code, 'manual_image_update')
    assert.equal(status.task, null)
    assert.deepEqual(status.history, [])

  } finally {
    await app.close()
  }
})

test('未知部署模式安全降级为手动更新且不启用更新操作', async () => {
  const app = Fastify()
  registerAdminUpdateStatusRoute(app, { requireAdmin: async () => {}, mode: resolveAdminUpdateMode('unsupported') })
  try {
    const response = await app.inject({ url: '/api/v1/admin/update/status' })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().mode, 'unknown')
    assert.equal(response.json().enabled, false)
    assert.equal(response.json().capability, 'manual')
    assert.equal(response.json().reason_code, 'deployment_unrecognized')
  } finally {
    await app.close()
  }
})

test('宿主机更新只向管理员开放，拒绝命令、地址和过期批准', async () => {
  const { createServer } = await import('node:http')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const dir = await mkdtemp(tmpdir() + '/delta-')
  const socketPath = dir + '/test.sock'
  const id = 'a'.repeat(64)
  const calls: string[] = []
  const server = createServer((req, res) => {
    calls.push(req.url!)
    const start = req.url === '/apply/' + id
    if (!start && req.url !== '/status') return res.writeHead(409).end('secret')
    res.writeHead(start ? 202 : 200).end(JSON.stringify({ id, bytes: 5, size: 300, phase: start ? 'running' : 'ready', extra: 'secret' }))
  })
  const app = Fastify()
  try {
    await new Promise<void>(resolve => server.listen(socketPath, resolve))
    registerAdminUpdateStatusRoute(app, {
      mode: 'standalone', socketPath,
      requireAdmin: async (req, reply) => { if (!req.headers.authorization) return reply.code(401).send() },
    })
    const headers = { authorization: 'admin' }
    const url = '/api/v1/admin/update/start'
    assert.equal((await app.inject({ method: 'POST', url, payload: { id } })).statusCode, 401)
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { id, command: 'test' } })).statusCode, 400)
    assert.equal((await app.inject({ method: 'POST', url, headers, payload: { id: '../status' } })).statusCode, 400)
    assert.equal(calls.length, 0)
    const status = await app.inject({ url: '/api/v1/admin/update/status', headers })
    assert.equal(status.json().task.id, id)
    assert.ok(!status.body.includes('secret'))
    const stale = await app.inject({ method: 'POST', url, headers, payload: { id: 'b'.repeat(64) } })
    assert.equal(stale.statusCode, 409)
    assert.ok(!stale.body.includes('secret'))
    const start = await app.inject({ method: 'POST', url, headers, payload: { id } })
    assert.equal(start.statusCode, 202)
    assert.equal(start.json().phase, 'running')
  } finally {
    await app.close()
    server.close()
    await rm(dir, { recursive: true, force: true })
  }
})
