import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../../src/app.js'

test('启用会话路由时也不能通过旧接口创建或撤销长期授权', async () => {
  const app = createApp({ appName: '合成测试', isReady: async () => true, listAgentSessions: async () => [] })
  try {
    const url = '/api/v1/agent/sessions/42/filesystem-authorization'
    for (const method of ['POST', 'DELETE', 'PUT'] as const) {
      assert.equal((await app.inject({ method, url })).statusCode, 404)
    }
    assert.equal((await app.inject({ method: 'POST', url: url + '/request' })).statusCode, 404)
  } finally { await app.close() }
})
