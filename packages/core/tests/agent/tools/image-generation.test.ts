import { expect, it } from 'vitest'
import { createToolRegistry } from '../../../src/agent/tools/registry.js'
import type { ProviderHttpRequest, ProviderTransport } from '../../../src/agent/providers/contracts.js'
import { createByokCredentialTestProbe } from '../../../src/byok/credential-probe.js'
import { canReuseByokKeyForDestination } from '../../../src/byok/policy.js'
import { inspectGenerationImage, minimaxImageOrigin, minimaxImageInput, prepareMiniMaxImageRequest } from '../../../src/agent/providers/minimax/image-generation.js'
import { listProviderModels } from '../../../src/agent/providers/diagnostics.js'
import { SEEDREAM_IMAGE_MODELS } from '../../../src/agent/providers/volcengine/models.js'
import { normalizePersistentArtifact } from '../../../src/agent/context/history/attachment-refs.js'
import { ARK_IMAGE_ORIGIN, SEEDREAM_IMAGE_MODEL, downloadSeedreamImage, inspectSeedreamReference, prepareSeedreamImageRequest, seedreamImageInput, seedreamImageInputFor } from '../../../src/agent/providers/volcengine/image-generation.js'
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

it('图片编辑按混合引用顺序上传字节，下载成功项并保留下载目录文件，无权访问时不向供应商发送', async () => {
  const sources: unknown[] = []
  const savedPath = '/personal/download/生成图片 1-test.png'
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
      expect(input.attachId).toBeUndefined()
      expect(input.filePath).toBe(savedPath)
      if (!deliveries.has(savedPath)) transmitted.push(savedPath)
      deliveries.add(savedPath)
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
    async store(active, _call, name, bytes) {
      expect(active.identity).toEqual(identity)
      expect(name).toBe('生成图片 1.png')
      expect(inspectGenerationImage(bytes).mime).toBe('image/png')
      return { path: savedPath, name: '生成图片 1-test.png', size_bytes: bytes.length }
    },
  }, selected)
  const registry = createToolRegistry({ tools: [tool], async authorize() { return true } })
  const call = { id: 'paid-call', name: 'generate_image', input: { prompt: '调整颜色', reference_images: references, n: 2 } }
  const result = await registry.tools.dispatch(call, scope)
  expect(result).toMatchObject({ kind: 'completed', successful: true, value: { status: 'partial', succeeded: 1, failed: 1,
    media: [{ filePath: savedPath, delivery: 'sent' }] } })
  if (result.kind !== 'completed') throw new Error('生图未完成')
  expect(normalizePersistentArtifact(result.artifact)).toMatchObject({ kind: 'generated_images', files: [{ file_path: savedPath, img_width: 1, img_height: 1 }] })
  expect(sources).toEqual(references)
  expect(await registry.tools.dispatch(call, scope)).toMatchObject({ kind: 'completed' })
  expect(transmitted).toEqual([savedPath])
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

it('Seedream 只公开方舟生图字段，使用同一端点按顺序上传已授权的参考图', async () => {
  const selected = { provider: 'volcengine' as const, apiKey: 'synthetic-key', baseUrl: ARK_IMAGE_ORIGIN, model: SEEDREAM_IMAGE_MODEL, version: 'ark-v1' }
  const calls: ProviderHttpRequest[] = []
  const receipts = new Map<string, unknown>()
  const sources: unknown[] = []
  let permit = true
  let confirm = true
  let version = selected.version
  let status = 200
  let result: unknown = { data: [{ url: 'https://images.example.test/result.png' }] }
  const confirmCounts: number[] = []
  const tool = createImageGenerationTool({
    core: {
      async operationWithTransaction(_context: unknown, id: string, _method: string, _args: unknown, work: () => Promise<unknown>) {
        if (receipts.has(id)) return { result: receipts.get(id), replayed: true }
        const result = await work()
        receipts.set(id, result)
        return { result, replayed: false }
      },
    } as ImageGenerationPorts['core'],
    async authorize() { return true },
    async binding() { return { ...selected, version } },
    async confirm(_scope, _call, summary) {
      confirmCounts.push(summary.count)
      return confirm ? true : { error: '用户拒绝' }
    },
    async withTransport(_signal, run) {
      return run({ async request(input) {
        calls.push(input)
        return input.method === 'GET' ? response(png) : { ...response(Buffer.from(JSON.stringify(result))), status }
      } })
    },
    async openReference(ref) {
      sources.push(ref)
      if (!permit && 'attach_id' in ref) return null
      const bytes = 'path' in ref ? reference : pngWithSize(160, 180)
      return { size: bytes.length, handle: {
        async read(buffer, offset, length, position) { return { bytesRead: bytes.copy(buffer, offset, position, position + length) } },
        async close() {},
      } }
    },
    async store(_scope, _call, name, bytes) {
      return { path: '/personal/download/' + name, name, size_bytes: bytes.length }
    },
  }, selected)
  const tools = createToolRegistry({ tools: [tool], async authorize() { return true } }).tools
  const schema = JSON.stringify(tool.definition.schema)
  expect(schema).toContain('"background"')
  for (const field of ['n', 'area', 'aspect_ratio', 'stream', 'model']) expect(schema).not.toContain(`"${field}":`)
  for (const args of [{ n: 2 }, { reference_images: [] }, { size: '512x512' }, { size: '15000x100' },
    { background: 'transparent', output_format: 'jpeg' }, { reference_images: Array(11).fill(references[0]) }]) {
    expect(seedreamImageInput.safeParse({ prompt: '调整颜色', ...args }).success).toBe(false)
  }
  const call = { id: 'ark-edit', name: 'generate_image', input: { prompt: '调整颜色', reference_images: references,
    size: '3840x2160', background: 'transparent', watermark: false } }
  permit = false
  await tools.dispatch(call, scope)
  permit = true
  confirm = false
  await tools.dispatch(call, scope)
  confirm = true
  version = 'rotated'
  await tools.dispatch(call, scope)
  expect(calls).toHaveLength(0)
  version = selected.version
  sources.length = 0
  await expect(tools.dispatch(call, scope)).resolves.toMatchObject({ kind: 'completed', successful: true })
  await expect(tools.dispatch(call, scope)).resolves.toMatchObject({ kind: 'completed', successful: true })
  expect(sources).toEqual(references)
  expect(confirmCounts.every(count => count === 1)).toBe(true)
  expect(calls).toHaveLength(2)
  expect(calls[0]).toMatchObject({
    url: ARK_IMAGE_ORIGIN + '/api/v3/images/generations', method: 'POST',
    body: { model: SEEDREAM_IMAGE_MODEL, response_format: 'url', prompt: '调整颜色', size: '3840x2160',
      background: 'transparent', watermark: false,
      image: [reference, pngWithSize(160, 180)].map(bytes => 'data:image/png;base64,' + bytes.toString('base64')) },
  })
  expect(calls[0]?.body).not.toHaveProperty('reference_images')
  expect(calls[1]?.headers).not.toHaveProperty('Authorization')

  // 旧供应商参数应在发起请求前被拒绝，并给模型可用于修正的方舟字段。
  const portrait = { prompt: '合成竖版页面', output_format: 'png' }
  const invalid = { ...portrait, area: '4K', aspect_ratio: '2:3', n: '1' }
  for (const id of ['ark-invalid', 'ark-invalid-retry']) {
    await expect(tools.dispatch({ id, name: 'generate_image', input: invalid }, scope)).resolves.toMatchObject({
      executed: false, successful: false,
      value: { error: 'tool_input_invalid', schema_hints: [expect.stringContaining('size')] },
    })
  }
  expect(calls).toHaveLength(2)
  await expect(tools.dispatch({ id: 'ark-corrected', name: 'generate_image',
    input: { ...portrait, size: '1536x2304' } }, scope)).resolves.toMatchObject({ successful: true })
  expect(calls).toHaveLength(4)
  expect(calls[2]).toMatchObject({ method: 'POST', body: { ...portrait, size: '1536x2304' } })
  for (const field of ['area', 'aspect_ratio', 'n']) expect(calls[2]?.body).not.toHaveProperty(field)

  for (const [id, code, httpStatus, expected] of [
    ['moderation', 'InputImageSensitiveContentDetected.PolicyViolation', 400, 'image_content_rejected'],
    ['rate-limit', 'SetLimitExceeded', 429, 'image_quota_exceeded'],
    ['item-error', 'OutputImageSensitiveContentDetected', 200, 'image_content_rejected'],
    ['server-error', 'InternalServiceError', 500, 'unknown'],
  ] as const) {
    status = httpStatus
    const error = { code, message: '私密提示词和 https://images.example.test/result.png' }
    result = id === 'item-error' ? { data: [{ error }] } : { error }
    const input = { id, name: 'generate_image', input: { prompt: '画一只鸟' } }
    const requestCount = calls.length
    const observed = await tools.dispatch(input, scope)
    expect(observed).toMatchObject({ kind: 'completed', successful: false,
      value: expected === 'unknown' ? { status: 'unknown' } : { code: expected } })
    expect(JSON.stringify(observed)).not.toMatch(/私密提示词|images\.example\.test/u)
    await tools.dispatch(input, scope)
    expect(calls).toHaveLength(requestCount + 1)
    expect(calls.at(-1)?.body).not.toHaveProperty('image')
  }
})

function pngWithSize(width: number, height: number) {
  const image = Buffer.from(png)
  image.writeUInt32BE(width, 16)
  image.writeUInt32BE(height, 20)
  return image
}

it('方舟测试凭据只读取模型目录，拒绝把密钥发送到非官方地址', async () => {
  const calls: ProviderHttpRequest[] = []
  const probe = createByokCredentialTestProbe({}, { createTransport: () => ({
    async request(input) { calls.push(input); return response(Buffer.from('{"data":[]}')) },
  }) })
  const input = { provider: 'volcengine', apiFormat: 'ark-image', baseUrl: ARK_IMAGE_ORIGIN + '/api/v3',
    model: SEEDREAM_IMAGE_MODEL, capability: 'image_generation' as const, apiKey: 'synthetic-key' }
  await expect(probe(input)).resolves.toMatchObject({ ok: true, message: expect.stringContaining('未发起生图') })
  await expect(probe({ ...input, baseUrl: 'https://invalid.example.test' })).resolves.toMatchObject({ ok: false })
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ method: 'GET', url: ARK_IMAGE_ORIGIN + '/api/v3/models' })
})


it('方舟图片下载逐跳校验 HTTPS，并且下载时不携带生图凭据', async () => {
  const urls: string[] = []
  let location = '/final.png'
  const transport: ProviderTransport = {
    async request(input) {
      urls.push(input.url)
      expect(input.headers).toEqual({})
      const image = response(png)
      return urls.length === 1 ? { ...image, status: 302, headers: { location } } : image
    },
  }
  const initial = 'https://images.example.test/initial'
  await expect(downloadSeedreamImage(transport, initial, scope.signal)).resolves.toMatchObject({ mime: 'image/png' })
  expect(urls).toEqual([initial, 'https://images.example.test/final.png'])
  urls.length = 0
  location = 'http://images.example.test/unsafe.png'
  await expect(downloadSeedreamImage(transport, initial, scope.signal)).rejects.toThrow('图片下载地址无效')
  expect(urls).toEqual([initial])
})


it('方舟模型列表按官方领域筛选，保留真实返回的旧版与未知生图版本', async () => {
  const [latest, pro] = SEEDREAM_IMAGE_MODELS
  const ids = [pro.id, latest.id, 'doubao-seedream-4-5-251128', 'synthetic-image-model']
  const rows = [
    { id: pro.id, domain: 'ImageGeneration' },
    { id: latest.id, domain: '' },
    { id: ids[2], domain: 'ImageGeneration' },
    { id: 'synthetic-chat', domain: 'VLM' },
    { id: 'synthetic-video', domain: 'VideoGeneration' },
    { id: ids[3], domain: 'ImageGeneration' },
    { id: pro.id, domain: 'ImageGeneration' },
  ]
  const calls: ProviderHttpRequest[] = []
  const transport: ProviderTransport = { async request(input) {
    calls.push(input)
    return response(Buffer.from(JSON.stringify({ data: rows })))
  } }
  const config = { provider: 'volcengine', api_format: 'ark-image', model: '',
    base_url: ARK_IMAGE_ORIGIN, api_key: 'synthetic-key' }
  const dependencies = { transport, digest: () => 'synthetic-digest' }
  await expect(listProviderModels(config, dependencies, scope.signal)).resolves.toEqual(ids.map(id => ({ id })))
  await expect(listProviderModels({ ...config, base_url: 'https://invalid.example.test' }, dependencies, scope.signal)).rejects.toThrow()
  expect(calls).toHaveLength(1)
  expect(calls[0]).toMatchObject({ url: ARK_IMAGE_ORIGIN + '/api/v3/models', method: 'GET', headers: { Authorization: 'Bearer synthetic-key' } })
})

it.each(SEEDREAM_IMAGE_MODELS)('$id 默认关闭可见水印，并尊重显式开关', async ({ id }) => {
  for (const options of [{}, { watermark: true }, { watermark: false }]) {
    const input = seedreamImageInputFor(id).parse({ prompt: '画一艘小船', ...options })
    const send = prepareSeedreamImageRequest(input, [], 'synthetic-key', id)
    const result = await send({ async request(request) {
      expect(request.body).toMatchObject({ watermark: options.watermark === true })
      return response(Buffer.from('{"data":[{"url":"https://images.example.test/p.png"}]}'))
    } }, scope.signal)
    expect(result.status).toBe('accepted')
  }
})

it('各 Seedream 版本使用各自尺寸和参考图限制，4.0 不公开透明输出参数', async () => {
  const [, pro, flash, legacy] = SEEDREAM_IMAGE_MODELS
  const prompt = '画一艘小船'
  for (const model of [pro, flash]) {
    const schema = seedreamImageInputFor(model.id)
    expect(schema.safeParse({ prompt, size: '1.5K' }).success).toBe(true)
    expect(schema.safeParse({ prompt, size: '2880x2880' }).success).toBe(false)
    expect(schema.safeParse({ prompt, background: 'transparent', output_format: 'png' }).success).toBe(false)
    const input = schema.parse({ prompt, background: 'transparent', output_format: 'png', reference_images: [references[0]] })
    const png = pngWithSize(128, 128)
    png[25] = 2
    expect(() => prepareSeedreamImageRequest(input, [inspectSeedreamReference(png)], 'synthetic-key', model.id)).toThrow('Alpha')
    png[25] = 6
    const send = prepareSeedreamImageRequest(input, [inspectSeedreamReference(png)], 'synthetic-key', model.id)
    const result = await send({ async request(input) {
      expect(input.body).toMatchObject({ model: model.id, watermark: false, background: 'transparent', image: 'data:image/png;base64,' + png.toString('base64') })
      return response(Buffer.from('{"data":[{"url":"https://images.example.test/p.png"}]}'))
    } }, scope.signal)
    expect(result.status).toBe('accepted')
  }
  const schema = seedreamImageInputFor(legacy.id)
  expect(schema.safeParse({ prompt, size: '4K', reference_images: Array(14).fill(references[0]) }).success).toBe(true)
  expect(schema.safeParse({ prompt, size: '1.5K' }).success).toBe(false)
  expect(schema.safeParse({ prompt, output_format: 'png' }).success).toBe(false)
  expect(schema.safeParse({ prompt, reference_images: Array(15).fill(references[0]) }).success).toBe(false)
})
