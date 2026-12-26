import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { providerSelection, withChatReasoning, chatReasoningOptions } from '@gugu/model-gateway/providers'
import { createDesktopCloudModels } from '../src/main/modules/agent/cloud/models.js'
import { createDesktopAgentModelService, createDesktopAgentModelStore } from '../src/main/modules/agent/model.js'
import { createWebSearchTool } from '@gugu/core/tools'
import { cloudModelPresetId } from '../src/main/modules/agent/cloud/model-id.js'

const accountId = '10000000-0000-4000-8000-000000000001'
const presetId = '20000000-0000-4000-8000-000000000001'
const origin = 'https://saas.example.invalid'
const token = 'a'.repeat(43)
const path = '/api/v1/desktop/inference/v1/messages'

describe('桌面咕咕云模型', () => {
  it.each([
    ['openai', 'gpt-5', 'responses', { reasoning: { effort: 'low' } }],
    ['anthropic', 'claude-opus-4-6', 'anthropic', { output_config: { effort: 'low' } }],
  ] as const)('托管 %s 按厂商档位发送，保留网关地址和管理端默认值', async (provider, model, api_format, expected) => {
    const session: RemoteSession = { provider: 'managed', origin, accountId, token }
    const cloud = createDesktopCloudModels({ read: async () => session }, async () => Response.json({ models: [{
      id: presetId, name: 'Example', provider, model, api_format, context_tokens: 4096, max_tokens: 128, thinking_mode: 'high',
    }] }))
    const { items: [entry] } = await cloud.list()
    expect(entry!.reasoningEfforts).toContain('low')
    const { config } = await cloud.resolve(entry!.id)
    expect(chatReasoningOptions({ ...config, managed_reasoning: false })).toEqual({})
    const selected = providerSelection(withChatReasoning(config, 'low'))
    expect(selected.policy.parameters(selected.config, api_format, 'chat')).toMatchObject(expected)
    expect(selected.config.base_url).toBe(origin + '/api/v1/desktop/inference/v1')
    expect(config.reasoning_effort).toBe('high')
  })

  it('复用目录请求，后台更新期间先显示同一账号的缓存', async () => {
    const session: RemoteSession = { provider: 'managed', origin, accountId, token }
    const entry = {
      id: presetId, name: 'Example', api_format: 'anthropic', provider: 'minimax',
      model: 'MiniMax-M3', context_tokens: 4096, max_tokens: 128,
    }
    const requested = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ models: [entry] }))
    const cloud = createDesktopCloudModels({ read: async () => session }, requested)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    try {
      const [first, second] = await Promise.all([cloud.list(), cloud.list()])
      expect(first.items).toHaveLength(1)
      expect(second).toEqual(first)
      expect(requested).toHaveBeenCalledTimes(1)
      clock.mockReturnValue(160_001)
      let resolveFetch!: (response: Response) => void
      requested.mockImplementationOnce(() => new Promise(resolve => { resolveFetch = resolve }))
      await expect(cloud.list()).resolves.toEqual({ ...first, refreshing: true })
      await expect(cloud.resolve(first.items[0]!.id)).resolves.toMatchObject({ config: { model: entry.model } })
      const updated = cloud.list(true)
      resolveFetch(Response.json({ models: [] }))
      await expect(updated).resolves.toEqual({ items: [] })
      await expect(cloud.resolve(first.items[0]!.id)).rejects.toMatchObject({ code: 'model_unavailable' })
      expect(requested).toHaveBeenCalledTimes(2)
    } finally { clock.mockRestore() }
  })

  it('断网保留显示目录，退出后丢弃未完成的旧账号目录', async () => {
    let session: RemoteSession | null = { provider: 'managed', origin, accountId, token }
    const requested = vi.fn<typeof fetch>()
    const cloud = createDesktopCloudModels({ read: async () => session }, requested)
    const items = [{ id: presetId, name: 'Example', provider: 'minimax', api_format: 'anthropic',
      model: 'MiniMax-M3', context_tokens: 4096, max_tokens: 128 }]
    requested.mockResolvedValueOnce(Response.json({ models: items }))
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    try {
      const initial = await cloud.list()
      clock.mockReturnValue(160_001)
      requested.mockRejectedValueOnce(new Error('offline'))
      await expect(cloud.list(true)).resolves.toEqual(initial)
      clock.mockReturnValue(170_002)
      let resolveFetch!: (response: Response) => void
      requested.mockImplementationOnce(() => new Promise(resolve => { resolveFetch = resolve }))
      await expect(cloud.list()).resolves.toEqual({ ...initial, refreshing: true })
      const oldAccount = cloud.list(true)
      await Promise.resolve()
      session = null
      await expect(cloud.list()).resolves.toEqual({ items: [] })
      resolveFetch(Response.json({ models: items }))
      await expect(oldAccount).resolves.toEqual({ items: [] })
    } finally { clock.mockRestore() }
  })

  it('复用同一会话的零余额，后台合并查询，到账后放行', async () => {
    let session: RemoteSession = { provider: 'managed', origin, accountId, token }
    const model = { id: presetId, name: 'Example', api_format: 'anthropic', provider: 'minimax',
      model: 'MiniMax-M3', context_tokens: 4096, max_tokens: 128 }
    const refreshed = Promise.withResolvers<Response>()
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async url =>
      String(url).endsWith('/billing/credits') ? refreshed.promise : Response.json({ models: [
        { ...model, free: false }, { ...model, id: accountId, free: true },
      ] }))
    const cloud = createDesktopCloudModels({ read: async () => session }, fetch)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100_000)
    try {
      const { items: [paid, free] } = await cloud.list()
      await expect(cloud.blocksSend(paid!.id)).resolves.toBe(false)
      cloud.rememberBalance(session, { monthlyFree: 800, freeRemaining: 0, paid: 0 })
      await expect(cloud.blocksSend(paid!.id)).resolves.toBe(true)
      await expect(cloud.blocksSend(free!.id)).resolves.toBe(false)
      const previous = session
      session = { ...session, token: 'b'.repeat(43) }
      await expect(cloud.blocksSend(paid!.id)).resolves.toBe(false)
      session = previous
      clock.mockReturnValue(140_000)
      await expect(cloud.blocksSend(paid!.id)).resolves.toBe(true)
      await expect(cloud.blocksSend(paid!.id)).resolves.toBe(true)
      expect(fetch).toHaveBeenCalledTimes(2)
      refreshed.resolve(Response.json({ monthly: { monthlyCredits: 800, used: 800, remaining: 0 }, balance: { balance: 1 } }))
      await vi.waitFor(() => expect(cloud.blocksSend(paid!.id)).resolves.toBe(false))
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally { clock.mockRestore() }
  })

  it('读取目录、保留厂商模型能力识别，并将凭据限定在当前账号和推理接口', async () => {
    let session: RemoteSession = { provider: 'managed', origin, accountId, token }
    const request = vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + token)
      expect(init?.redirect).toBe('error')
      return Response.json({ models: [{
        id: presetId, name: 'Example', api_format: 'anthropic', provider: 'minimax',
        model: 'MiniMax-M3', context_tokens: 4096, max_tokens: 128,
        thinking_mode: 'high', free: true, image: true, audio: false, video: true, web_search_enabled: true,
      }] })
    })
    const cloud = createDesktopCloudModels({ read: async () => session }, request)
    const { items: [entry] } = await cloud.list()
    expect(entry).toMatchObject({ model: '咕咕云 · Example', free: true })
    expect(cloudModelPresetId(entry?.id)).toBe(presetId)
    const resolved = await cloud.resolve(entry!.id)
    expect(resolved.config).toMatchObject({ model: 'MiniMax-M3', provider: 'minimax', api_format: 'anthropic',
      thinking: 'adaptive', reasoning_effort: 'high', image: true, audio: false, video: true, web_search_enabled: true })
    expect(resolved.config).not.toHaveProperty('api_key')
    await expect(cloud.authorize(entry!.id, origin + path)).resolves.toBe(token)
    const searchPath = origin + '/api/v1/desktop/inference/v1/search/'
    await expect(cloud.authorize(entry!.id, searchPath + presetId)).resolves.toBe(token)
    await expect(cloud.authorize(entry!.id, searchPath + accountId)).rejects.toThrow()
    const tool = createWebSearchTool(resolved.config, {
      digest: () => '',
      async withTransport() { throw new Error('unexpected local transport') },
      async searchRemote(input) { return { result: input.query ?? null } },
    })
    expect(tool?.validate({ query: 'probe' }).success).toBe(true)
    expect(tool?.validate({ query: 'probe', api_key: 'unexpected' }).success).toBe(false)
    const upload = origin + '/api/v1/desktop/inference/v1/media/video/'
    await expect(cloud.authorize(entry!.id, upload + presetId)).resolves.toBe(token)
    await expect(cloud.authorize(entry!.id, upload + accountId)).rejects.toThrow()
    await expect(cloud.authorize(entry!.id, 'https://other.example.invalid' + path)).rejects.toThrow()
    await expect(cloud.authorize(entry!.id, origin + '/api/v1/auth/profile')).rejects.toThrow()
    const directory = await mkdtemp(join(tmpdir(), 'gugu-cloud-selection-'))
    try {
      const encryption = {
        isAsyncEncryptionAvailable: async () => true,
        encryptStringAsync: async (value: string) => Buffer.from(value),
        decryptStringAsync: async (ciphertext: Buffer) => ({ result: ciphertext.toString(), shouldReEncrypt: false }),
      }
      const reopen = () => createDesktopAgentModelService(createDesktopAgentModelStore(directory, encryption), undefined, cloud)
      const service = reopen()
      const local = await service.put({
        provider: 'local', apiFormat: 'openai', baseUrl: 'http://127.0.0.1:1/v1', model: 'synthetic-local', apiKey: '',
      }, null)
      const pinned = await service.resolveRunModelSelection()
      await service.setDefault(entry!.id)
      expect((await reopen().listForChat()).defaultId).toBe(entry!.id)
      expect(await reopen().resolveRunModelSelection()).toEqual(resolved)
      expect(await reopen().resolveRunModelSelection(pinned.id)).toEqual(pinned)
      const previous = session
      session = { ...session, accountId: '10000000-0000-4000-8000-000000000002' }
      await expect(reopen().resolveRunModelSelection(entry!.id)).rejects.toThrow()
      expect(await reopen().resolveRunModelSelection()).toEqual(pinned)
      await expect(cloud.authorize(entry!.id, origin + path)).rejects.toThrow()
      session = previous
      await service.setDefault(local.defaultId!)
      expect(await reopen().resolveRunModelSelection()).toEqual(pinned)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
