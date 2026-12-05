import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopCloudModels } from '../src/main/agent/cloud/models.js'
import { createDesktopAgentModelService, createDesktopAgentModelStore } from '../src/main/agent/model.js'
import { createWebSearchTool } from '#core-source/agent/tools/search/index.js'
import { cloudModelPresetId } from '../src/main/agent/cloud/model-id.js'

const accountId = '10000000-0000-4000-8000-000000000001'
const presetId = '20000000-0000-4000-8000-000000000001'
const origin = 'https://saas.example.invalid'
const token = 'a'.repeat(43)
const path = '/api/v1/desktop/inference/v1/messages'

describe('桌面咕咕云模型', () => {
  it('读取目录、保留厂商模型能力识别，并将凭据限定在当前账号和推理接口', async () => {
    let session: RemoteSession = { provider: 'official-saas', origin, accountId, token }
    const request = vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer ' + token)
      expect(init?.redirect).toBe('error')
      return Response.json({ models: [{
        id: presetId, name: 'Example', api_format: 'anthropic', provider: 'minimax',
        model: 'MiniMax-M3', context_tokens: 4096, max_tokens: 128,
        thinking_mode: 'high', image: true, audio: false, video: true, web_search_enabled: true,
      }] })
    })
    const cloud = createDesktopCloudModels({ read: async () => session }, request)
    const [entry] = await cloud.list()
    expect(entry?.model).toBe('咕咕云 · Example')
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
