import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { desktopByokInferenceRoot, desktopByokModelPath, desktopByokRefHeader } from '@gugu/model-gateway/desktop-inference'
import type { ProviderHttpRequest } from '@gugu/model-gateway/providers'
import { createDesktopByokInference } from '../../src/modules/byok/desktop-inference.js'
import { registerDesktopByokInference } from '../../src/modules/byok/desktop-inference-routes.js'
import { createDesktopPlatformModel } from '../../src/modules/byok/desktop-platform-model.js'
import { recordDesktopPlatformUsage } from '../../src/modules/byok/desktop-platform-usage.js'

test('平台推理按预设限制单次输出，累计用量不阻止连续或并发请求，断开后取消上游', async () => {
  const ref = 'host_' + 'a'.repeat(12) + '_' + 'b'.repeat(36)
  const owner = '00000000-0000-4000-8000-000000000001'
  const requests: ProviderHttpRequest[] = []
  const ledger: unknown[][] = []
  let finishUpstream: (() => void) | undefined
  let holdStream: Promise<void> | undefined
  let cancelled = false
  let upstreamStatus = 200
  const pool = {
    async connect() {
      return {
        async query(sql: string, values: unknown[] = []) {
          if (sql.includes('SELECT 1 FROM users')) return { rows: [{}] }
          if (sql.includes('INSERT INTO agent_usage')) ledger.push(values)
          return { rows: [] }
        },
        release() {},
      }
    },
  }
  const inference = createDesktopByokInference(pool as never, {
    secret: 'synthetic-signing-key', enabled: () => true,
    async decrypt() { throw new Error('平台模型不应读取 BYOK 密钥') },
    createTransport() { throw new Error('应走平台传输') },
    platform: {
      async select() {
        return {
          ref, config: { provider: 'openai', api_format: 'openai', api_key: 'synthetic-platform-key',
            model: '平台模型', base_url: 'https://models.example.test/v1', context_tokens: 2048, max_tokens: 512 },
          modelRef: 'active', systemPrompt: '', byokEnabled: true, accessScopeHash: '', contextScopeKey: undefined,
          localDeployment: false, release() {},
        }
      },
      createTransport() {
        return {
          async request(request) {
            requests.push(request)
            const pending = holdStream
            holdStream = undefined
            return {
              status: upstreamStatus, headers: { 'content-type': 'text/event-stream' }, cancel() { if (pending) { cancelled = true; finishUpstream?.() } },
              body: (async function* () {
                if (pending) {
                  yield Buffer.from('data: {"choices":[{"delta":{"content":"开始"}}]}\n\n')
                  await pending
                  if (cancelled) return
                }
                yield Buffer.from('data: {"choices":[],"usage":{"prompt_tokens":8,')
                yield Buffer.from('"completion_tokens":4}}\n\ndata: [DONE]\n\n')
              })(),
            }
          },
        }
      },
    },
  })
  const app = Fastify()
  registerDesktopByokInference(app, { requireUser: async () => {}, ownerIdFromRequest: () => owner }, inference)
  try {
    const model = await app.inject({ method: 'POST', url: desktopByokModelPath, payload: {} })
    assert.equal(model.statusCode, 200, model.body)
    assert.equal(model.json().ref, ref)
    assert.doesNotMatch(model.body, /synthetic-platform-key/)
    const send = (payload: object) => app.inject({
      method: 'POST', url: desktopByokInferenceRoot + '/chat/completions',
      headers: { [desktopByokRefHeader]: ref }, payload,
    })
    assert.equal((await send({ stream: true, messages: [{ role: 'user', content: '你好' }],
      tools: [{ type: 'web_search' }] })).statusCode, 422)
    assert.equal(requests.length, 0)
    const response = await send({ stream: true, messages: [{ role: 'user', content: '你好' }],
      stream_options: { include_usage: false }, model: '绕过请求', n: 99, max_tokens: 999, usage: { prompt_tokens: 0 } })
    assert.equal(response.statusCode, 200, response.body)
    assert.match(response.body, /\[DONE\]/)
    assert.equal(requests[0]!.headers.Authorization, 'Bearer synthetic-platform-key')
    assert.deepEqual(requests[0]!.body, {
      messages: [{ role: 'user', content: '你好' }], max_tokens: 512, stream: true, stream_options: { include_usage: true }, model: '平台模型',
    })
    assert.deepEqual(ledger[0]?.slice(0, 7), [owner, null, 8, 4, 0, 0, null])
    assert.equal(ledger[0]?.[12], 'desktop')
    assert.equal((await send({ messages: [], max_tokens: 128 })).statusCode, 200)
    const secondBody = requests[1]!.body
    assert.ok(secondBody && 'max_tokens' in secondBody)
    assert.equal(secondBody.max_tokens, 128)
    upstreamStatus = 429
    assert.equal((await send({ messages: [] })).statusCode, 429)
    assert.equal(requests.length, 3)
    upstreamStatus = 200

    holdStream = new Promise<void>(resolve => { finishUpstream = resolve })
    const origin = await app.listen({ port: 0, host: '127.0.0.1' })
    const streaming = await fetch(origin + desktopByokInferenceRoot + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', [desktopByokRefHeader]: ref },
      body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: '暂停示例' }] }),
    })
    const reader = streaming.body!.getReader()
    assert.match(Buffer.from((await reader.read()).value!).toString(), /开始/)
    assert.equal((await send({ stream: true, messages: [] })).statusCode, 200)
    await reader.cancel()
    for (let i = 0; i < 100 && !cancelled; i++) await new Promise(resolve => setTimeout(resolve, 10))
    assert.ok(cancelled)
  } finally {
    finishUpstream?.()
    await app.close()
  }
})

test('平台模型版本绑定账号和真实配置，密钥轮换后旧绑定失效', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-platform-model-'))
  const env = { AI__PROVIDER: 'openai', AI__MODEL: '合成平台模型',
    AI__API_KEY: 'synthetic-upstream-key', AI__BASE_URL: 'https://model.example.test/v1' }
  try {
    const select = createDesktopPlatformModel(join(directory, 'override.json'), env, 'synthetic-version-secret')
    const signal = new AbortController().signal
    const model = await select('owner-a', signal)
    model.release()
    assert.match(model.ref, /^host_[a-f0-9]{12}_[a-f0-9]{36}$/)
    assert.doesNotMatch(model.ref, /synthetic/)
    const pinned = await select('owner-a', signal, model.ref)
    pinned.release()
    assert.equal(pinned.config.model, '合成平台模型')
    await assert.rejects(select('owner-b', signal, model.ref), { statusCode: 409 })
    env.AI__API_KEY = 'synthetic-rotated-key'
    await assert.rejects(select('owner-a', signal, model.ref), { statusCode: 409 })
  } finally { await rm(directory, { recursive: true, force: true }) }
})

const databaseUrl = process.env.GUGU_WEBUI_TEST_DATABASE_URL
test('独立 PostgreSQL 无需额度字段即可保存平台用量和估算来源', { skip: !databaseUrl && '需要隔离 PostgreSQL' }, async () => {
  const { randomUUID } = await import('node:crypto')
  const { Pool } = await import('pg')
  const schema = 'desktop_platform_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  const pool = new Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema, max: 3 })
  const owner = randomUUID()
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`)
    await pool.query(`CREATE TABLE users (id uuid PRIMARY KEY);
      CREATE TABLE agent_usage (user_id uuid, session_id int, tokens_in int, tokens_out int,
        cache_read int, cache_write int, cache_round_stats jsonb, model text, provider text, is_byok boolean,
        tools_used jsonb, scenario text, input_source text, created_at timestamptz,
        relay_call_id uuid, relay_report jsonb);
      CREATE UNIQUE INDEX gugu_usage_relay_call ON agent_usage(user_id,relay_call_id) WHERE relay_call_id IS NOT NULL`)
    await pool.query('INSERT INTO users VALUES ($1)', [owner])
    const config = { model: '合成平台模型', provider: 'openai' }
    const usage = { input: 4, output: 2, cacheRead: 1, cacheWrite: 0, contextInput: 5 }
    const report = { callId: crypto.randomUUID(), status: 'cancelled', bytes: 12, usage,
      details: { images: null, audioSeconds: null, videoSeconds: null, reasoningTokens: 0, cacheRead: 1, cacheWrite: null },
    } as const
    await Promise.all([1, 2].map(() => recordDesktopPlatformUsage(pool, owner, config, usage, false, report)))
    const stored = await pool.query('SELECT relay_report FROM agent_usage WHERE relay_call_id=$1', [report.callId])
    assert.equal(stored.rowCount, 1)
    assert.deepEqual(stored.rows[0].relay_report, { ...report.details, status: 'cancelled', bytes: 12, input: 4, output: 2 })
    await recordDesktopPlatformUsage(pool, owner, config, usage, true)
    const result = await pool.query('SELECT input_source, tokens_in, tokens_out, is_byok FROM agent_usage WHERE user_id=$1 ORDER BY input_source', [owner])
    assert.deepEqual(result.rows, ['desktop', 'desktop_estimated'].map(input_source => ({
      input_source, tokens_in: 4, tokens_out: 2, is_byok: false,
    })))
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await admin.end()
  }
})
