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
