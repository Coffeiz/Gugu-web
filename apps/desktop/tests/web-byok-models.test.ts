import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { desktopByokInferenceRoot, desktopByokModelPath, desktopByokRefHeader } from '@gugu/model-gateway/desktop-inference'
import { createDesktopAgentModelService, createDesktopAgentModelStore } from '../src/main/modules/agent/model.js'
import { createDesktopRunModelTransport, isDesktopHttpModelGateway } from '@gugu/core/desktop/model-transport'
import { createDesktopWebByokModels } from '../src/main/modules/agent/web-byok-models.js'
import { closeHttpServer } from './support/http-server.js'

it('登录后合并账号和本机模型，本机选择按账号隔离，退出恢复设备选择', async () => {
  const original: RemoteSession = {
    origin: 'http://account.example.test', accountId: '10000000-0000-4000-8000-000000000001',
    token: 'synthetic-session', provider: 'self-hosted',
  }
  let session: RemoteSession | null = null
  let current: number | null = 1
  const reference = (id: number) => `byok_${id}_${String(id).repeat(40)}`
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (input, init) => {
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer synthetic-session')
    expect(init?.redirect).toBe('error')
    const url = new URL(String(input))
    expect(url.origin).toBe(original.origin)
    if (url.pathname === '/api/v1/byok/models/llm') {
      if (init?.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({ id: 'preset:first' })
        current = null
        return new Response(null,{ status:204 })
      }
      return Response.json({ defaultId:'preset:first', items:[{ id:'preset:first', provider:'openai', model:'平台模型' }] })
    }
    if (url.pathname === '/api/v1/byok') return Response.json({ enabled: true, status: 'ready', items: [1, 2].map(id => ({
      id, capability: 'llm', provider: 'openai', base_url: '', api_format: 'openai', model: `远程模型 ${id}`, has_value: true, enabled: current === id,
    })) })
    if (url.pathname === '/api/v1/byok/llm-selection') {
      current = JSON.parse(String(init?.body)).credential_id
      return new Response(null, { status: 204 })
    }
    if (url.pathname !== desktopByokModelPath) throw new Error('未预期的请求')
    const { ref } = JSON.parse(String(init?.body))
    const platformRef = 'host_' + 'a'.repeat(12) + '_' + 'b'.repeat(36)
    const id = ref === platformRef ? null : ref ? Number(ref.split('_')[1]) : current
    return Response.json({
      ref: id === null ? platformRef : reference(id), provider: 'openai', api_format: 'openai', model: id === null ? '平台模型' : `远程模型 ${id}`,
      context_tokens: 4096, max_tokens: 256, image: false, audio: false, video: false,
    })
  })
  const remote = createDesktopWebByokModels({ read: async () => session }, fetch)
  const directory = await mkdtemp(join(tmpdir(), 'gugu-web-byok-'))
  try {
    const store = createDesktopAgentModelStore(directory, {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async value => Buffer.from(value),
      decryptStringAsync: async value => ({ result: value.toString(), shouldReEncrypt: false }),
    })
    const service = createDesktopAgentModelService(store, undefined, undefined, remote)
    await service.put({ provider: 'local', apiFormat: 'openai', model: '合成本地模型', baseUrl: 'http://127.0.0.1:1/v1', apiKey: '' }, null)
    const local = await service.resolveRunModelSelection()
    session = { ...original, provider: 'managed' }
    expect((await service.listForChat()).items.map(item => item.id)).toEqual([local.id])
    await service.selectForChat(local.id)
    expect((await service.resolveRunModelSelection()).id).toBe(local.id)
    expect(fetch).not.toHaveBeenCalled()

    session = original
    const { items, defaultId } = await service.listForChat()
    expect(defaultId).toBe(items[1]?.id)
    expect(items.map(item => item.id)).toContain(local.id)
    const before = fetch.mock.calls.length
    await service.selectForChat(local.id)
    expect(await service.resolveRunModelSelection()).toEqual(local)
    expect(fetch.mock.calls.length).toBe(before)
    expect((await service.listForChat()).defaultId).toBe(local.id)
    session = { ...original, accountId: '10000000-0000-4000-8000-000000000002' }
    expect((await service.listForChat()).defaultId).not.toBe(local.id)
    session = original
    await service.selectForChat(items[1]!.id)
    const pinned = await service.resolveRunModelSelection()
    expect(pinned.config).toMatchObject({ model: '远程模型 1', base_url: original.origin + desktopByokInferenceRoot })
    expect(pinned.config).not.toHaveProperty('api_key')
    await service.selectForChat(items[2]!.id)
    expect((await service.resolveRunModelSelection()).config.model).toBe('远程模型 2')
    await service.selectForChat(items[0]!.id)
    const platform = await service.resolveRunModelSelection()
    expect(platform.config.model).toBe('平台模型')
    const endpoint = new URL(original.origin + desktopByokInferenceRoot)
    for (const id of [pinned.id, platform.id]) {
      expect(isDesktopHttpModelGateway(id, endpoint)).toBe(true)
      expect(isDesktopHttpModelGateway(id, new URL(endpoint.href + '/api'))).toBe(true)
      expect(isDesktopHttpModelGateway(id, new URL(endpoint.href + '/other'))).toBe(false)
      expect(isDesktopHttpModelGateway(id, new URL(endpoint.href + '?bad=1'))).toBe(false)
      await expect(remote.authorize(id, 'http://other.example.test' + desktopByokInferenceRoot + '/chat/completions')).rejects.toMatchObject({ code: 'model_unavailable' })
    }
    expect(isDesktopHttpModelGateway(items[0]!.id, endpoint)).toBe(false)
    expect(platform.id).toMatch(/^host_/)
    expect((await service.listForChat()).defaultId).toBe(items[0]?.id)
    expect(await remote.authorize(platform.id, original.origin + desktopByokInferenceRoot + '/chat/completions')).toBe(original.token)
    expect(await service.resolveRunModelSelection(pinned.id)).toEqual(pinned)
    const target = original.origin + desktopByokInferenceRoot + '/chat/completions'
    await expect(remote.authorize(pinned.id, target)).resolves.toBe(original.token)
    await expect(remote.authorize(pinned.id, 'https://other.example.test')).rejects.toMatchObject({ code: 'model_unavailable' })
    session = { ...original, accountId: '10000000-0000-4000-8000-000000000002' }
    await expect(remote.authorize(pinned.id, target)).rejects.toMatchObject({ code: 'model_unavailable' })
    await expect(service.selectForChat(items[1]!.id)).rejects.toMatchObject({ code: 'model_unavailable' })
    session = null
    expect(await service.resolveRunModelSelection()).toEqual(local)
    await expect(service.resolveRunModelSelection(pinned.id)).rejects.toMatchObject({ code: 'model_unavailable' })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

it('推理传输只向已授权的登录源传递账号令牌，并保留流式分片', async () => {
  let headers
  const server = createServer((request, response) => {
    headers = request.headers
    request.resume()
    response.writeHead(200, { 'Content-Type': 'text/event-stream' })
    response.write('data: {"delta":"第一段"}\n\n')
    response.end('data: [DONE]\n\n')
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('合成模型服务未监听')
    const origin = `http://127.0.0.1:${address.port}`
    const url = origin + desktopByokInferenceRoot + '/chat/completions'
    const base = { provider: 'openai', api_format: 'openai', model: '合成模型', base_url: origin + desktopByokInferenceRoot }
    const ref = 'byok_1_' + '1'.repeat(40)
    const modelId = ref + '_' + '2'.repeat(20)
    const transport = createDesktopRunModelTransport(base, modelId, undefined, async (id, target) => {
      expect(id).toBe(modelId)
      if (target !== url) throw new Error('目标未授权')
      return 'synthetic-session'
    }).snapshot(base).create()
    try {
      const input = { method: 'POST' as const, headers: { 'X-API-Key': 'discarded-placeholder' }, body: { stream: true } }
      await expect(transport.request({ ...input, url: origin + '/wrong' }, new AbortController().signal)).rejects.toThrow('目标未授权')
      const reply = await transport.request({ ...input, url }, new AbortController().signal)
      const chunks: Buffer[] = []
      for await (const chunk of reply.body) chunks.push(Buffer.from(chunk))
      const output = Buffer.concat(chunks).toString()
      expect(output).toContain('第一段')
      expect(output).toContain('[DONE]')
      expect(headers).toMatchObject({ authorization: 'Bearer synthetic-session', [desktopByokRefHeader]: ref })
      expect(headers).not.toHaveProperty('x-api-key')
    } finally { await transport.close() }
  } finally {
    await closeHttpServer(server)
  }
})

it.each(['speech_to_text', 'image_generation'] as const)('桌面选择 %s 时拒绝向切换后的账号提交旧目录', async kind => {
  const session: RemoteSession = {
    origin: 'https://account.example.test', accountId: '10000000-0000-4000-8000-000000000001',
    token: 'synthetic-session', provider: 'self-hosted',
  }
  const request = vi.fn<typeof fetch>(async (input, init) => {
    expect(new URL(String(input)).pathname).toBe('/api/v1/byok/models/' + kind)
    if (init?.method === 'PUT') {
      expect(JSON.parse(String(init.body))).toEqual({ id: 'preset:demo' })
      return new Response(null, { status: 204 })
    }
    return Response.json({ defaultId: null, items: [{ id: 'preset:demo', provider: 'minimax', model: 'demo' }] })
  })
  let current = session
  const api = createDesktopWebByokModels({ read: async () => current }, request)
  const result = await api.auxiliary(kind)
  await api.auxiliary(kind, 'preset:demo', result!.scope)
  current = { ...session, accountId: '10000000-0000-4000-8000-000000000002' }
  await expect(api.auxiliary(kind, 'preset:demo', result!.scope)).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(2)
})
