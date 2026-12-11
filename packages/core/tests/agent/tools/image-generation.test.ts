import { expect, it } from 'vitest'
import { createToolRegistry } from '../../../src/agent/tools/registry.js'
import type { ProviderHttpRequest, ProviderTransport } from '../../../src/agent/providers/contracts.js'
import { createByokCredentialTestProbe } from '../../../src/byok/credential-probe.js'
import { canReuseByokKeyForDestination } from '../../../src/byok/policy.js'
import { inspectGenerationImage, minimaxImageOrigin, minimaxImageInput, prepareMiniMaxImageRequest } from '../../../src/agent/providers/minimax/image-generation.js'
import { normalizePersistentArtifact } from '../../../src/agent/context/history/attachment-refs.js'
import { createImageGenerationTool, type ImageGenerationPorts } from '../../../src/agent/tools/media-generation/index.js'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvt0AAAAASUVORK5CYII=', 'base64')
const reference = Buffer.from(png)
reference.writeUInt32BE(128, 16)
reference.writeUInt32BE(128, 20)
const identity = { ownerId: '12345678-1234-4321-8123-123456789012', sessionId: '1', runId: 'synthetic' }
const scope = { identity, roundId: '1', signal: new AbortController().signal, resolution: null,
  async execute(): Promise<never> { throw new Error('未声明额外执行端口') } }
const references = [{ path: '输入.png' }, { attach_id: 'a'.repeat(32) }]
const selected = { apiKey: 'synthetic-key', baseUrl: 'https://api.minimax.io', version: 'first' }

function response(bytes: Uint8Array) {
  return { status: 200, headers: {}, body: (async function* () { yield bytes })(), cancel() {} }
}

it('文生图只发送官方模型与声明参数，拒绝无效尺寸及同项混填', async () => {
  const request = await prepareMiniMaxImageRequest(minimaxImageInput.parse({ prompt: '小船' }), [], selected.apiKey, selected.baseUrl)
  const calls: ProviderHttpRequest[] = []
  await request({
    async request(input) {
      calls.push(input)
      return response(Buffer.from(JSON.stringify({ data: [{ url: 'https://images.example.test/p.png' }] })))
    },
  }, scope.signal)
  expect(calls[0]).toMatchObject({ url: 'https://api.minimax.io/v1/images/generations',
    timeoutMs: 610_000, body: { model: 'MiniMax-H3-Image', prompt: '小船', n: 1, response_format: 'url', stream: false } })
  for (const fields of [{ size: '2048x1024', area: '2K' }, { size: '100x100' }, { aspect_ratio: '4:1' },
    { n: 5 }, { reference_images: [] }, { reference_images: [{ path: '图.png', attach_id: 'b'.repeat(16) }] }]) {
    expect(minimaxImageInput.safeParse({ prompt: '小船', ...fields }).success).toBe(false)
  }
})

it('图片编辑按混合引用顺序上传字节，下载成功项并保留附件，无权访问时不向供应商发送', async () => {
  const sources: unknown[] = []
  const calls: ProviderHttpRequest[] = []
  const first = Buffer.concat([reference, Buffer.from('first-image')])
  const second = Buffer.concat([reference, Buffer.from('second-image')])
  let interrupt = false
  const transport: ProviderTransport = {
    async request(input) {
      calls.push(input)
      if (interrupt) throw new Error('合成连接中断')
      if (input.method === 'GET') return response(png)
      expect(input.url).toBe('https://api.minimax.io/v1/images/edits')
      const bytes = Buffer.concat(await Array.fromAsync(input.body as AsyncIterable<Uint8Array>))
      const boundary = input.headers?.['Content-Type']?.split('boundary=')[1]
      expect(boundary).toBeTruthy()
      expect(bytes.byteLength).toBe(input.bodyLength)
      const body = bytes.toString('utf8')
      expect(body.match(/name="image\[\]"/g)).toHaveLength(2)
      expect(body).toContain('调整颜色')
      expect(body).toContain('first-image')
      expect(body).toContain('second-image')
      expect(body.indexOf('first-image')).toBeLessThan(body.indexOf('second-image'))
      expect(body.endsWith(`--${boundary}--\r\n`)).toBe(true)
      expect(body).not.toContain('输入.png')
      expect(body).not.toContain(references[1]?.attach_id)
      return response(Buffer.from(JSON.stringify({ data: [{ url: 'https://images.example.test/p.png' }, { error: { code: 'synthetic' } }] })))
    },
  }
  let permit = true
  let sizeChanged = false
  let closed = 0
  const receipts = new Map()
  const deliveries = new Set<string>()
  const transmitted: string[] = []
  const core = {
    async operationWithTransaction(_context: unknown, id: string, _method: string, _args: unknown, work: () => Promise<unknown>) {
      if (receipts.has(id)) return { result: receipts.get(id), replayed: true }
      const result = await work()
      receipts.set(id, result)
      return { result, replayed: false }
    },
  } as ImageGenerationPorts['core']
  const tool = createImageGenerationTool({
    core, async authorize() { return permit }, async binding() { return selected },
    async confirm() { return true }, async withTransport(_signal, run) { return run(transport) },
    async sendImAttachment(input) {
      expect(input.identity).toEqual(identity)
      expect(input.roundId).toBe(scope.roundId)
      expect(input.toolCallId).toBe('paid-call')
      if (!input.attachId) throw new Error('缺少合成图片附件')
      if (!deliveries.has(input.attachId)) transmitted.push(input.attachId)
      deliveries.add(input.attachId)
      return 'sent'
    },
    async openReference(ref) {
      sources.push(ref)
      const bytes = 'path' in ref ? first : second
      return { size: sizeChanged ? bytes.length - 1 : bytes.length, handle: {
        async read(buffer, offset, length, position) { return { bytesRead: bytes.copy(buffer, offset, position, position + length) } },
        async close() { closed++ },
      } }
    },
    async store(_identity, image) {
      expect(inspectGenerationImage(image.bytes).mime).toBe('image/png')
      return { attach_id: 'b'.repeat(32), name: '生成图片 1', ext: 'png', kind: 'image', size_bytes: image.bytes.length,
        img_width: image.width, img_height: image.height }
    },
  }, selected)
  const registry = createToolRegistry({ tools: [tool], async authorize() { return true } })
  const call = { id: 'paid-call', name: 'generate_image', input: { prompt: '调整颜色', reference_images: references, n: 2 } }
  const result = await registry.tools.dispatch(call, scope)
  expect(result).toMatchObject({ kind: 'completed', successful: true, value: { status: 'partial', succeeded: 1, failed: 1,
    media: [{ attachmentId: 'b'.repeat(32), delivery: 'sent' }] } })
  if (result.kind !== 'completed') throw new Error('生图未完成')
  expect(normalizePersistentArtifact(result.artifact)).toMatchObject({ kind: 'generated_images', files: [{ attach_id: 'b'.repeat(32) }] })
  expect(sources).toEqual(references)
  expect(await registry.tools.dispatch(call, scope)).toMatchObject({ kind: 'completed' })
  expect(transmitted).toEqual(['b'.repeat(32)])
  permit = false
  expect(await registry.tools.dispatch({ ...call, id: 'denied-call' }, scope)).toMatchObject({ successful: false })
  expect(calls).toHaveLength(2)
  permit = true
  sizeChanged = true
  await expect(registry.tools.dispatch({ ...call, id: 'changed-file' }, scope))
    .resolves.toMatchObject({ successful: false, executed: false })
  expect(closed).toBe(3)
  expect(calls).toHaveLength(2)
  sizeChanged = false
  interrupt = true
  const interrupted = { ...call, id: 'interrupted-call' }
  expect(await registry.tools.dispatch(interrupted, scope)).toMatchObject({ value: { status: 'unknown' } })
  expect(await registry.tools.dispatch(interrupted, scope)).toMatchObject({ value: { status: 'unknown' } })
  expect(calls).toHaveLength(3)
})

it('国内外生图凭据只读验证，目录不含 H3 仍可验证鉴权，旧密钥不会跨区复用', async () => {
  const stored = { provider: 'minimax', model: 'MiniMax-H3-Image', capability: 'image_generation' as const,
    api_format: 'minimax-image', base_url: 'https://api.minimax.cn' }
  expect(canReuseByokKeyForDestination(stored, { ...stored, base_url: 'https://api.minimax.cn/v1/' })).toBe(true)
  expect(canReuseByokKeyForDestination(stored, { ...stored, base_url: 'https://api.minimax.io' })).toBe(false)
  expect(minimaxImageOrigin('https://api.minimax.io.example.test')).toBeNull()
  for (const origin of ['https://api.minimax.cn', 'https://api.minimax.io']) {
    const calls: ProviderHttpRequest[] = []
    let status = 200
    const probe = createByokCredentialTestProbe({}, { createTransport: () => ({
      async request(input) {
        calls.push(input)
        const body = status === 200 ? { data: [{ id: 'MiniMax-M3' }] } : { error: { message: 'synthetic-key' } }
        return { ...response(Buffer.from(JSON.stringify(body))), status }
      },
    }) })
    const input = { ...stored, baseUrl: origin, apiFormat: stored.api_format, apiKey: 'synthetic-key' }
    await expect(probe(input)).resolves.toMatchObject({ ok: true, status: 200 })
    status = 401
    const rejected = await probe(input)
    expect(rejected).toMatchObject({ ok: false, status: 401, message: expect.stringContaining('鉴权失败') })
    expect(JSON.stringify(rejected)).not.toContain('synthetic-key')
    await expect(probe({ ...input, baseUrl: 'https://invalid.example.test' })).resolves.toMatchObject({ ok: false })
    expect(calls).toHaveLength(2)
    for (const call of calls) {
      expect(call).toMatchObject({ url: origin + '/v1/models', method: 'GET', headers: { Authorization: 'Bearer synthetic-key' } })
      expect(call.body).toBeUndefined()
    }
  }
})
