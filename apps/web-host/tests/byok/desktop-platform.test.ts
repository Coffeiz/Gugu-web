import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { desktopByokInferenceRoot, desktopByokModelPath, desktopByokRefHeader } from '@gugu/core/byok/desktop-inference'
import type { ProviderHttpRequest } from '@gugu/core/providers'
import { createDesktopByokInference } from '../../src/modules/byok/desktop-inference.js'
import { registerDesktopByokInference } from '../../src/modules/byok/desktop-inference-routes.js'
import { createDesktopPlatformModel } from '../../src/modules/byok/desktop-platform-model.js'
import { createDesktopPlatformQuota } from '../../src/modules/byok/desktop-platform-quota.js'

test('平台推理使用 Web 限额和账本，上游报告结算后拒绝下一请求', async () => {
  const ref = 'host_' + 'a'.repeat(12) + '_' + 'b'.repeat(36)
  const owner = '00000000-0000-4000-8000-000000000001'
  const requests: ProviderHttpRequest[] = []
  const ledger: unknown[][] = []
  let limitWeekly = 12
  let finishUpstream: (() => void) | undefined
  let holdStream: Promise<void> | undefined
  let releaseCount = 0
  const pool = {
    async connect() {
      return {
        async query(sql: string, values: unknown[] = []) {
          if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: true }] }
          if (sql.includes('SELECT u.id::text')) return { rows: [{
            quota_window_started_at: new Date(), token_limit_6h: 100, token_limit_weekly: limitWeekly,
            has_active_byok: true, timezone: 'UTC',
          }] }
          if (sql.includes('AS used_6h')) {
            assert.equal(values[3], false)
            const used = ledger.reduce((sum, row) => sum + Number(row[2]) + Number(row[3]), 0)
            return { rows: [{ used_6h: used, used_weekly: used }] }
          }
          if (sql.includes('SELECT u.token_limit_6h')) {
            assert.deepEqual(values, [owner])
            return { rows: [{ token_limit_6h: 100 }] }
          }
          if (sql.includes('RETURNING quota_window_started_at')) return { rows: [{ started: new Date() }] }
          if (sql.includes('AS total')) return { rows: [{ total: 0 }] }
          if (sql.includes('INSERT INTO agent_usage')) ledger.push(values)
          return { rows: [] }
        },
        release() { releaseCount++ },
      }
    },
  }
  const admit = createDesktopPlatformQuota(pool as never, {
    defaultLimit6h: 100, defaultLimitWeekly: 12, byokEnabled: true, localDeployment: false, serverTimezone: 'UTC',
  })
  const inference = createDesktopByokInference(pool as never, {
    secret: 'synthetic-signing-key', enabled: () => true,
    async decrypt() { throw new Error('平台模型不应读取 BYOK 密钥') },
    createTransport() { throw new Error('应走平台传输') },
    platform: {
      defaultLimit6h: 100, admit,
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
            return {
              status: 200, headers: { 'content-type': 'text/event-stream' }, cancel() {},
              body: (async function* () {
                if (holdStream) {
                  yield Buffer.from('data: {"choices":[{"delta":{"content":"开始"}}]}\n\n')
                  await holdStream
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
      messages: [{ role: 'user', content: '你好' }], max_tokens: 12, stream: true, stream_options: { include_usage: true }, model: '平台模型',
    })
    assert.deepEqual(ledger[0]?.slice(0, 7), [owner, null, 8, 4, 0, 0, null])
    assert.equal(ledger[0]?.[12], 'desktop')
    assert.equal((await send({ messages: [] })).statusCode, 429)
    assert.equal(requests.length, 1)
    limitWeekly = 100
    assert.equal((await send({ messages: [] })).statusCode, 200)

    holdStream = new Promise<void>(resolve => { finishUpstream = resolve })
    const origin = await app.listen({ port: 0, host: '127.0.0.1' })
    const streaming = await fetch(origin + desktopByokInferenceRoot + '/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', [desktopByokRefHeader]: ref },
      body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: '暂停示例' }] }),
    })
    const reader = streaming.body!.getReader()
    assert.match(Buffer.from((await reader.read()).value!).toString(), /开始/)
    assert.equal((await send({ stream: true, messages: [] })).statusCode, 429)
    await reader.cancel()
    const releasesBefore = releaseCount
    finishUpstream?.()
    for (let i = 0; i < 50 && releaseCount === releasesBefore; i++)
      await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(ledger.length, 3)
    assert.equal(ledger[2]?.[3], 4)
    assert.ok(releaseCount > releasesBefore)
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
test('独立 PostgreSQL 中跨连接锁定同一账号，平台用量计入 Web 六小时窗口', { skip: !databaseUrl && '需要隔离 PostgreSQL' }, async () => {
  const { randomUUID } = await import('node:crypto')
  const { Pool } = await import('pg')
  const schema = 'desktop_platform_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: databaseUrl, max: 1 })
  const pool = new Pool({ connectionString: databaseUrl, options: '-c search_path=' + schema, max: 3 })
  const owner = randomUUID()
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`)
    await pool.query(`CREATE TABLE users (id uuid PRIMARY KEY, quota_window_started_at timestamptz,
      token_limit_6h int, token_limit_weekly int, timezone text);
      CREATE TABLE user_provider_credentials (user_id uuid, capability text, enabled boolean);
      CREATE TABLE agent_usage (user_id uuid, session_id int, tokens_in int, tokens_out int,
        cache_read int, cache_write int, cache_round_stats jsonb, model text, provider text, is_byok boolean,
        tools_used jsonb, scenario text, input_source text, created_at timestamptz)`)
    await pool.query("INSERT INTO users VALUES ($1, now(), 10, 100, 'UTC')", [owner])
    await pool.query("INSERT INTO user_provider_credentials VALUES ($1, 'llm', true)", [owner])
    await pool.query('INSERT INTO agent_usage(user_id, tokens_in, tokens_out, is_byok, created_at) VALUES ($1,3,1,false,now()),($1,90,10,true,now())', [owner])
    const settings = { defaultLimit6h: 10, defaultLimitWeekly: 100, byokEnabled: true, localDeployment: false, serverTimezone: 'UTC' }
    const config = { defaultLimit6h: 10, byokEnabled: true, localDeployment: false, isByok: false, model: '合成平台模型', provider: 'openai' }
    const admit = createDesktopPlatformQuota(pool, settings)
    const secondProcess = createDesktopPlatformQuota(pool, settings)
    const lease = await admit(owner, config)
    try {
      assert.equal(lease.remaining, 6)
      await assert.rejects(secondProcess(owner, config), { statusCode: 429 })
      await lease.record({ input: 4, output: 2, cacheRead: 1, cacheWrite: 0, contextInput: 5 })
    } finally { await lease.close() }
    await assert.rejects(secondProcess(owner, config), { statusCode: 429 })
    assert.deepEqual((await pool.query("SELECT tokens_in,tokens_out,cache_read,is_byok FROM agent_usage WHERE input_source='desktop'")).rows,
      [{ tokens_in: 4, tokens_out: 2, cache_read: 1, is_byok: false }])
  } finally {
    await pool.end()
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
    await admin.end()
  }
})
