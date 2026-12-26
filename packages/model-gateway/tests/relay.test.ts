import test from 'node:test'
import assert from 'node:assert/strict'
import { createRelayUsage } from '../dist/index.js'
import { platformModelWire } from '../dist/relay.js'
import { modelChoiceOf, resolveModelSelection } from '../dist/selection.js'

test('恢复时保留显式平台绑定，拒绝不合法的个人引用', async () => {
  assert.equal(await resolveModelSelection(modelChoiceOf('platform'), () => 7), null)
  assert.equal(await resolveModelSelection(modelChoiceOf(null), () => 7), 7)
  assert.equal(modelChoiceOf('preset:abc'), 'preset:abc')
  for (const id of ['0','1e2','preset:','2147483648']) assert.throws(() => modelChoiceOf(id))
})

test('协议转发拒绝外部图片，剔除伪造的凭据、用量及模型', () => {
  const body = platformModelWire('openai', { messages: [], api_key: 'fake', usage: {}, model: 'fake', max_tokens: 99 }, 'owner', 12)
  assert.equal(body.max_tokens, 12)
  for (const key of ['model','api_key','usage']) assert.ok(!(key in body))
  assert.throws(() => platformModelWire('openai', { messages: [{ role: 'user', content: [
    { type: 'image_url', image_url: 'https://example.invalid' },
  ] }] }, 'owner', 12))
})

test('分包、重复累计帧、零值和缺报分别处理', () => {
  const usage = createRelayUsage('anthropic', 'text/event-stream')
  for (const event of [{message:{usage:{input_tokens:2,cache_read_input_tokens:3}}},{usage:{output_tokens:0}},{usage:{output_tokens:0}}]) {
    for (const byte of Buffer.from('data: '+JSON.stringify(event)+'\r\n\r\n')) usage.push(Uint8Array.of(byte))
  }
  assert.deepEqual(usage.finish(), {input:2,output:0,cacheRead:3,cacheWrite:0})
  assert.deepEqual(usage.finish(), usage.finish())
  const stream = createRelayUsage('ollama','application/x-ndjson')
  stream.push(Buffer.from('{"prompt_eval_count":0}'))
  assert.deepEqual(stream.finish(), {input:0,output:null,cacheRead:0,cacheWrite:0})
})

test('同名模型按来源区分，失效或歧义的默认项不回退', async () => {
  const { combineAccountModels } = await import('../dist/catalog.js')
  const host = { defaultId: 'preset:a', items: [{ id: 'preset:a', model: 'alpha', provider: 'demo' }] }
  const item = { id: 1, model: 'alpha', provider: 'demo', enabled: true, has_value: true }
  assert.equal(combineAccountModels(host, [item]).defaultId, '1')
  assert.equal(combineAccountModels({ ...host, items: [] }, []).defaultId, null)
  for (const models of [[item, { ...item, id: 2 }], [{ ...item, id: 2 }, item]]) {
    assert.equal(combineAccountModels(host, models).defaultId, null)
  }
})

test('断流只报告一次，统计失败不重试、不改变响应', async () => {
  const { observeRelayBody } = await import('../dist/index.js')
  const abort = new AbortController()
  let reads = 0
  const results: string[] = []
  const source = async function* () { reads++; yield Buffer.from('abc'); reads++ }
  const body = observeRelayBody(source(), { protocol: 'openai', mediaType: 'text/event-stream', signal: abort.signal,
    async report(result) { results.push(result.status); throw new Error('模拟统计故障') } })
  assert.deepEqual((await body.next()).value, Buffer.from('abc'))
  abort.abort()
  await body.return()
  await body.return()
  assert.equal(reads, 1)
  assert.deepEqual(results, ['cancelled'])
})

test('重复累计帧保留推理与媒体用量，缺报不计为零', () => {
  const usage = createRelayUsage('openai', 'application/x-ndjson')
  for (let i = 0; i < 2; i++) {
    usage.push(Buffer.from(JSON.stringify({ usage: { completion_tokens: 9,
      completion_tokens_details: { reasoning_tokens: 5 }, images: 0, audio_seconds: 1.5 } }) + '\n'))
  }
  usage.push(Buffer.from('{"usage":{"images":-1,"audio_seconds":-1}}'))
  assert.equal(usage.finish().output, 9)
  assert.deepEqual(usage.details(), { reasoningTokens: 5, images: 0, audioSeconds: 1.5,
    videoSeconds: null, cacheRead: null, cacheWrite: null })
})
