import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import test from 'node:test'
import { gatewayRequest, modelNetwork, modelPayload, modelTransport } from '../dist/index.js'

test('仅开发代理可解析合成地址，直连、私网和生产代理均保留拦截', async t => {
  const targets: string[] = []
  const proxy = createServer()
  proxy.on('connect', (req, socket) => {
    targets.push(req.url!)
    socket.end('HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n')
  })
  await new Promise<void>(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => proxy.close())
  const address = proxy.address()
  assert.ok(address && typeof address !== 'string')
  const HTTP_PROXY = 'http://127.0.0.1:' + address.port
  async function send(mode: string, host: string, noProxy = '') {
    const transport = modelTransport({
      ...modelNetwork({ NODE_ENV: mode, HTTP_PROXY, NO_PROXY: noProxy }),
      resolve: async () => [{ family: 4, address: host === 'internal.test' ? '10.0.0.1' : '198.18.0.1' }],
    })
    try {
      await gatewayRequest(transport)('http://' + host, { signal: AbortSignal.timeout(2000) })
    } finally { await transport.close() }
  }
  await assert.rejects(send('production', 'model.test'), { code: 'input_rejected' })
  await assert.rejects(send('development', 'internal.test'), { code: 'input_rejected' })
  await assert.rejects(send('development', 'model.test', 'model.test'), { code: 'input_rejected' })
  assert.deepEqual(targets, [])
  await assert.rejects(send('development', 'model.test'))
  assert.deepEqual(targets, ['model.test:80'])
})

test('流式响应提前结束时释放上游，重定向不会转发', async () => {
  let cancelled = 0
  const send = gatewayRequest({
    async request(input) {
      return {
        status: input.method === 'POST' ? 200 : 307, headers: { 'content-type': 'text/event-stream' },
        body: (async function* () { yield Uint8Array.of(1); yield Uint8Array.of(2) })(),
        cancel() { cancelled++ },
      }
    },
  })
  const response = await send('https://model.test', { method: 'POST', body: '{}' })
  for await (const chunk of response.body!) { assert.equal(chunk[0], 1); break }
  assert.equal(cancelled, 1)
  await assert.rejects(send('https://model.test'), { code: 'protocol' })
  assert.equal(cancelled, 2)
})

test('锁定模型并强制请求流式用量，Responses 不在上游保存', () => {
  const body = { model: 'other', stream: true, stream_options: { include_usage: false, extra: true } }
  assert.deepEqual(modelPayload(body, 'selected', 'openai'), {
    model: 'selected', stream: true, stream_options: { include_usage: true, extra: true },
  })
  assert.equal(body.stream_options.include_usage, false)
  assert.equal(modelPayload({ store: true }, 'selected', 'responses').store, false)
})
