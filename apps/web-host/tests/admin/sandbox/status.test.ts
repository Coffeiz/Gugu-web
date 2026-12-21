import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import { registerSandboxStatusRoute } from '../../../src/modules/admin/sandbox.js'
import { createApp } from '../../../src/app.js'

test('管理员沙盒状态反映 Bubblewrap、Shell 开关和 egress readiness，不暴露旧 Docker 字段', async () => {
  let authorized = false
  const app = Fastify()
  registerSandboxStatusRoute(app, {
    async requireAdmin(_request, reply) { if (!authorized) return reply.code(401).send({ detail: 'unauthorized' }) },
    async readSettings() {
      return {
        shellEnabled: true, shellDangerousEnabled: false, sandboxEnabled: true, sandboxReady: true,
        filesystemAuthorizationEnabled: true, networkProfile: 'egress',
        egressProxyUrl: 'http://127.0.0.1:8123',
      }
    },
    async readiness() { return { supported: true, executionBackend: 'bubblewrap', checkAvailable: true, checks: { shell: true, pty: false, stdio: true }, proxyEnforcement: true } },
  })
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/sandbox/status' })).statusCode, 401)
    authorized = true
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/sandbox/status' })
    assert.equal(response.statusCode, 200)
    assert.deepEqual(JSON.parse(response.body), {
      enabled: true,
      sandbox_ready: true,
      shell_enabled: true,
      shell_dangerous_enabled: false,
      runtime_supported: true,
      pty_ready: false,
      runtime_checks: { shell: true, pty: false, stdio: true },
      execution_backend: 'bubblewrap',
      readiness_checked: true,
      state: 'ready',
      message: 'Bubblewrap 执行环境已就绪',
      network_profile: 'egress',
      egress_proxy_configured: true,
      egress_proxy_url: 'http://127.0.0.1:8123',
      egress_network_ready: true,
      egress_config_error: null,
      egress_available: true,
      egress_enabled: true,
    })
    assert.equal('docker_installed' in response.json(), false)
  } finally { await app.close() }
})

test('egress 被选中但代理执行能力未就绪时，管理员看到不可用而不是绿色 ready', async () => {
  const app = Fastify()
  registerSandboxStatusRoute(app, {
    async requireAdmin() {},
    async readSettings() {
      return {
        shellEnabled: true, shellDangerousEnabled: true, sandboxEnabled: true, sandboxReady: false,
        sandboxReason: 'Bubblewrap 代理专用出站未就绪', filesystemAuthorizationEnabled: true,
        networkProfile: 'egress', egressProxyError: 'Bubblewrap 代理专用出站未就绪',
      }
    },
    async readiness() { return { supported: true, executionBackend: 'bubblewrap', checkAvailable: true, proxyEnforcement: false, proxyEnforcementReason: 'Bubblewrap 代理专用出站未就绪' } },
  })
  try {
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/sandbox/status' })
    assert.equal(response.statusCode, 200)
    const body = response.json()
    assert.equal(body.state, 'egress_unready')
    assert.equal(body.egress_enabled, false)
    assert.equal(body.egress_network_ready, false)
    assert.equal(body.egress_config_error, 'Bubblewrap 代理专用出站未就绪')
  } finally { await app.close() }
})

test('生产 createApp 将沙盒状态路由置于真实 Admin guard 后', async () => {
  let authorized = false
  const app = createApp({
    appName: 'test', isReady: async () => true,
    adminAuth: {
      registerRoutes() {},
      async requireAdmin(_request, reply) { if (!authorized) return reply.code(401).send({ detail: 'unauthorized' }) },
      async verifyAdmin() { return authorized },
    },
    sandboxStatus: {
      async readSettings() {
        return {
          shellEnabled: true, shellDangerousEnabled: true, sandboxEnabled: false, sandboxReady: false,
          sandboxReason: 'Shell 沙盒已关闭', filesystemAuthorizationEnabled: true, networkProfile: 'none',
        }
      },
      async readiness() { return { supported: true, executionBackend: 'bubblewrap', checkAvailable: true, proxyEnforcement: false } },
    },
  })
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/api/v1/admin/sandbox/status' })).statusCode, 401)
    authorized = true
    const response = await app.inject({ method: 'GET', url: '/api/v1/admin/sandbox/status' })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().state, 'disabled')
  } finally { await app.close() }
})

test('Bubblewrap 根据实际隔离能力和管理员开关报告代理状态', async () => {
  const app = Fastify()
  let proxy = false
  let supported = false
  let networkProfile: 'none' | 'egress' = 'none'
  registerSandboxStatusRoute(app, {
    async requireAdmin() {},
    async readSettings() {
      return { shellEnabled: true, shellDangerousEnabled: false, sandboxEnabled: true,
        sandboxReady: supported && (networkProfile === 'none' || proxy), networkProfile, egressProxyUrl: 'http://127.0.0.1:8123' }
    },
    async readiness() {
      return { executionBackend: 'bubblewrap', supported,
        checkAvailable: true, proxyEnforcement: proxy }
    },
  })
  try {
    const url = '/api/v1/admin/sandbox/status'
    const unready = (await app.inject(url)).json()
    assert.equal(unready.execution_backend, 'bubblewrap')
    assert.equal(unready.state, 'runtime_unavailable')
    supported = true
    const ready = (await app.inject(url)).json()
    assert.equal(ready.execution_backend, 'bubblewrap')
    assert.equal(ready.message, 'Bubblewrap 执行环境已就绪')
    assert.equal(ready.egress_available, false)
    networkProfile = 'egress'
    const unavailableProfile = (await app.inject(url)).json()
    assert.equal(unavailableProfile.state, 'egress_unready')
    assert.ok(unavailableProfile.egress_config_error)
    proxy = true
    const enabled = (await app.inject(url)).json()
    assert.equal(enabled.egress_enabled, true)
    assert.equal(enabled.sandbox_ready, true)
    networkProfile = 'none'
    const disabled = (await app.inject(url)).json()
    assert.equal(disabled.egress_available, true)
    assert.equal(disabled.egress_enabled, false)
  } finally { await app.close() }
})
