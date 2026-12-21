import assert from 'node:assert/strict'
import { request as httpRequest } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import Fastify from 'fastify'
import { registerAgentChatRoutes, type AgentChatService } from '../../../src/modules/agent/chat/routes.js'

test('聊天流保持前端事件顺序，异常不泄露原文，续看和取消按认证 owner 查询', async () => {
  const app = Fastify()
  const calls: unknown[] = []
  const service: AgentChatService = {
    async start(owner, body, origin) {
      calls.push([owner, body.message, origin])
      return (async function* () {
        yield { type: 'session_id', session_id: 7 }
        yield { type: 'delta', text: '你好' }
        throw new Error('secret-token')
      })()
    },
    async resume(owner, id, _signal, runId) {
      calls.push([owner, id, runId])
      return runId === 'completed-run' ? (async function* () { yield { type: 'done', run_id: runId } })() : null
    },
    async wake() { return false },
    async cancel(owner, id) { calls.push([owner, id]); return { ok: true, outcome: 'requested' } },
    async readSubagentSnapshot(owner, id, runId, childId) {
      calls.push([owner, id, runId, childId])
      return { rounds: [{ toolCalls: [{ name: 'shell', shellDescription: '检查合成目录' }] }] }
    },
  }
  registerAgentChatRoutes(app, {
    requireUser: async (request, reply) => { if (!request.headers.authorization) return reply.code(401).send() },
    userIdFromRequest: () => 'owner-a', service,
  })
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/agent/chat', payload: { message: 'hi' } })).statusCode, 401)
  for (const message of ['/compact', '/workspace show']) {
    const unsupported = await app.inject({ method: 'POST', url: '/api/v1/agent/chat', headers: { authorization: 'test' }, payload: { message } })
    assert.equal(unsupported.statusCode, 422)
    assert.match(unsupported.json().detail, /当前网页聊天入口不支持/)
  }
  const response = await app.inject({ method: 'POST', url: '/api/v1/agent/chat', headers: { authorization: 'test', 'x-client-id': 'client' }, payload: { message: 'hi' } })
  assert.match(response.headers['content-type']!, /^text\/event-stream/)
  const events = response.body.trim().split('\n\n').map(line => JSON.parse(line.slice(6)))
  assert.deepEqual(events.map(event => event.type), ['session_id', 'delta', 'error', 'done'])
  assert.doesNotMatch(response.body, /secret-token/)
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/agent/sessions/8/stream', headers: { authorization: 'test' } })).statusCode, 404)
  const replay = await app.inject({ method: 'GET', url: '/api/v1/agent/sessions/8/stream?run_id=completed-run', headers: { authorization: 'test' } })
  assert.match(replay.body, /"run_id":"completed-run"/)
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/agent/sessions/8/stream?run_id=one&run_id=two', headers: { authorization: 'test' } })).statusCode, 422)
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/agent/sessions/8/cancel', headers: { authorization: 'test' } })).json().outcome, 'requested')
  const snapshotUrl = '/api/v1/agent/sessions/8/subagent-snapshot?run_id=completed-run&child_id=0123abcd'
  assert.equal((await app.inject(snapshotUrl)).statusCode, 401)
  assert.equal((await app.inject({ url: snapshotUrl + '&child_id=ffffffff', headers: { authorization: 'test' } })).statusCode, 422)
  const snapshot = await app.inject({ url: snapshotUrl, headers: { authorization: 'test' } })
  assert.equal(snapshot.headers['cache-control'], 'no-store')
  assert.equal(snapshot.json().rounds[0].toolCalls[0].shellDescription, '检查合成目录')
  assert.deepEqual(calls, [['owner-a', 'hi', 'client'], ['owner-a', 8, undefined], ['owner-a', 8, 'completed-run'],
    ['owner-a', 8], ['owner-a', 8, 'completed-run', '0123abcd']])
  await app.close()
})

test('客户端断开聊天 SSE 会释放订阅，但不取消已入队的后台 Run', async () => {
  const app = Fastify()
  let subscriptionSignal: AbortSignal | undefined
  let starts = 0
  let cancelCalled = false
  let closeSubscription!: () => void
  const subscriptionClosed = new Promise<void>(resolve => { closeSubscription = resolve })
  const service: AgentChatService = {
    async start(_owner, _body, _origin, signal) {
      subscriptionSignal = signal
      starts++
      return (async function* () {
        try {
          yield { type: 'session_id', session_id: 7, run_id: 'synthetic-run' }
          if (signal?.aborted) return
          await new Promise<void>(resolve => signal?.addEventListener('abort', () => resolve(), { once: true }))
        } finally { closeSubscription() }
      })()
    },
    async resume(owner, id, _signal, runId) {
      assert.deepEqual([owner, id, runId], ['owner-a', 7, 'synthetic-run'])
      return (async function* () { yield { type: 'done', run_id: runId } })()
    },
    async wake() { return false },
    async cancel() { cancelCalled = true; return { ok: true } },
  }
  registerAgentChatRoutes(app, {
    requireUser: async (request, reply) => { if (!request.headers.authorization) return reply.code(401).send() },
    userIdFromRequest: () => 'owner-a', service,
  })
  await app.listen({ host: '127.0.0.1', port: 0 })
  const port = (app.server.address() as AddressInfo).port
  try {
    const receipt = await new Promise<string>((resolve, reject) => {
      const req = httpRequest({ host: '127.0.0.1', port, path: '/api/v1/agent/chat', method: 'POST',
        headers: { authorization: 'test', 'content-type': 'application/json' } }, response => {
        response.once('data', chunk => { req.destroy(); resolve(chunk.toString()) })
        response.once('error', reject)
      })
      req.once('error', error => { if ((error as NodeJS.ErrnoException).code !== 'ECONNRESET') reject(error) })
      req.end(JSON.stringify({ message: '合成消息' }))
    })
    await Promise.race([subscriptionClosed, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('SSE 订阅未及时释放')), 2_000))])
    assert.equal(subscriptionSignal?.aborted, true)
    assert.match(receipt, /"run_id":"synthetic-run"/)
    const resumed = await app.inject({
      url: '/api/v1/agent/sessions/7/stream?run_id=synthetic-run',
      headers: { authorization: 'test' },
    })
    assert.equal(resumed.statusCode, 200)
    assert.deepEqual(JSON.parse(resumed.body.trim().slice(6)), { type: 'done', run_id: 'synthetic-run' })
    assert.equal(starts, 1)
    assert.equal(cancelCalled, false)
  } finally {
    await app.close()
  }
})

test('Web 聊天与 Desktop Core RPC 接受相同的显式消息标识和语言', async t => {
  const { validateCommandParams } = await import('@gugu/core/transport')
  const app = Fastify()
  t.after(() => app.close())
  registerAgentChatRoutes(app, {
    requireUser: async () => {},
    userIdFromRequest: () => 'owner-a',
    service: {
      async start() { return (async function* () { yield { type: 'done' } })() },
      async resume() { return null },
      async wake() { return false },
    async cancel() { return { ok: true, outcome: 'requested' } },
    },
  })
  for (const [clientId, locale, valid] of [
    ['a'.repeat(64), 'ja-JP', true],
    ['a'.repeat(65), 'ja-JP', false],
    ['', 'en-US', false],
    ['device:message_1', 'zh-CN', true],
    ['device:message_1', 'zh-TW', false],
  ] as const) {
    const response = await app.inject({
      method: 'POST', url: '/api/v1/agent/chat',
      payload: { message: '你好', client_message_id: clientId, locale },
    })
    assert.equal(response.statusCode, valid ? 200 : 422, JSON.stringify({ clientId, locale }))
    const validate = () => validateCommandParams('agent.sessions.startRun', {
      id: 1, text: '你好', clientId, locale, model: { model: 'test-model', base_url: 'https://example.com' },
    })
    if (valid) assert.doesNotThrow(validate)
    else assert.throws(validate, { code: 'invalid_request' })
  }
})
