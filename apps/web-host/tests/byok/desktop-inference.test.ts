import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import { desktopByokInferenceRoot, desktopByokModelPath, desktopByokRefHeader } from '@gugu/model-gateway/desktop-inference'
import type { ProviderHttpRequest } from '@gugu/model-gateway/providers'
import { createDesktopByokInference } from '../../src/modules/byok/desktop-inference.js'
import { registerDesktopByokInference } from '../../src/modules/byok/desktop-inference-routes.js'

test('账号推理只把厂商密钥发送到绑定的上游，不跨 owner 或随账号切换改变已绑定模型', async () => {
  let selected = 7
  let revision = '1'
  const secret = 'synthetic-provider-secret'
  const requests: ProviderHttpRequest[] = []
  let closes = 0
  let echo = false
  const inference = createDesktopByokInference({
    connect: async () => ({
      async query(query: string, params: readonly unknown[] = []) {
        if (query.includes('user_provider_bindings')) return { rows: [{ credential_id: selected }] }
        if (query.includes('user_provider_credentials') && params[0] === 'owner-a') {
          return { rows: [{
            id: params[1], revision, provider: 'openai', api_format: 'openai', base_url: 'https://provider.example.test/v1',
            model: `合成模型 ${params[1]}`, context_tokens: 8192, max_tokens: 128,
            encrypted_value: 'synthetic-envelope', image: false, audio: false, video: false,
            thinking: null, reasoning_effort: null, reasoning_persistence: 'off', image_detail: 'auto',
          }] }
        }
        return { rows: [] }
      },
      release() {},
    }),
  } as never, {
    secret: 'synthetic-version-key', enabled: () => true, decrypt: async () => secret,
    createTransport: () => ({
      async request(request) {
        requests.push(request)
        return {
          status: 200, headers: { 'content-type': 'text/event-stream', 'x-api-key': secret },
          body: (async function* () {
            if (echo) {
              yield Buffer.from('data: {"text":"' + secret.slice(0, 9))
              yield Buffer.from(secret.slice(9) + '"}\n\n')
            } else yield Buffer.from('data: {"text":"正常回复"}\n\n')
          })(),
          cancel() {},
        }
      },
      async close() { closes++ },
    }),
  })
  const app = Fastify()
  registerDesktopByokInference(app, {
    requireUser: async (request, reply) => {
      if (!['owner-a', 'owner-b'].includes(String(request.headers.authorization))) await reply.code(401).send()
    },
    ownerIdFromRequest: request => String(request.headers.authorization),
  }, inference)
  try {
    const denied = await app.inject({ method: 'POST', url: desktopByokModelPath, payload: {} })
    assert.equal(denied.statusCode, 401)
    const lookup = await app.inject({ method: 'POST', url: desktopByokModelPath, headers: { authorization: 'owner-a' }, payload: {} })
    assert.equal(lookup.statusCode, 200, lookup.body)
    assert.doesNotMatch(lookup.body, /synthetic-provider-secret|provider\.example/)
    const { ref } = lookup.json()
    const relay = (owner: string, path = '/chat/completions') => app.inject({
      method: 'POST', url: desktopByokInferenceRoot + path,
      headers: { authorization: owner, [desktopByokRefHeader]: ref, 'x-api-key': 'client-supplied-key' },
      payload: { model: '客户端试图替换', messages: [], stream: true },
    })
    assert.equal((await relay('owner-b')).statusCode, 409)
    assert.equal((await relay('owner-a', '/messages')).statusCode, 409)
    assert.equal(requests.length, 0)
    selected = 8
    const pinned = await app.inject({ method: 'POST', url: desktopByokModelPath,
      headers: { authorization: 'owner-a' }, payload: { credential_id: 7 } })
    assert.equal(pinned.statusCode, 200)
    assert.equal(pinned.json().ref, ref)
    assert.equal((await app.inject({ method: 'POST', url: desktopByokModelPath,
      headers: { authorization: 'owner-b' }, payload: { credential_id: 7 } })).statusCode, 409)
    const output = await relay('owner-a')
    assert.equal(output.statusCode, 200)
    assert.match(output.body, /正常回复/)
    assert.equal(output.headers['x-api-key'], undefined)
    assert.equal(requests[0]?.url, 'https://provider.example.test/v1/chat/completions')
    assert.equal(requests[0]?.headers.Authorization, 'Bearer ' + secret)
    assert.equal((requests[0]?.body as { model?: string }).model, '合成模型 7')
    assert.equal(requests[0]?.allowLocal, false)
    assert.equal(closes, 1)
    echo = true
    const echoed = await inference.request('owner-a', ref, '/chat/completions', { messages: [], stream: true }, new AbortController().signal)
    try {
      let forwarded = ''
      await assert.rejects(async () => {
        for await (const chunk of echoed.response.body) forwarded += Buffer.from(chunk).toString()
      })
      assert.doesNotMatch(forwarded, /synthetic-provider-secret/)
    } finally {
      await echoed.response.cancel()
      await echoed.close()
    }
    revision = '2'
    assert.equal((await relay('owner-a')).statusCode, 409)
    assert.equal(requests.length, 2)
  } finally { await app.close() }
})
