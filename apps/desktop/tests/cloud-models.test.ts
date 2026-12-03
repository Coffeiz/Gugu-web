import { describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopCloudModels } from '../src/main/agent/cloud-models.js'
import { cloudModelPresetId } from '../src/main/agent/cloud-model-id.js'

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
      }] })
    })
    const cloud = createDesktopCloudModels({ read: async () => session }, request)
    const [entry] = await cloud.list()
    expect(entry?.model).toBe('咕咕云 · Example')
    expect(cloudModelPresetId(entry?.id)).toBe(presetId)
    const resolved = await cloud.resolve(entry!.id)
    expect(resolved.config).toMatchObject({ model: 'MiniMax-M3', provider: 'minimax', api_format: 'anthropic' })
    expect(resolved.config).not.toHaveProperty('api_key')
    await expect(cloud.authorize(entry!.id, origin + path)).resolves.toBe(token)
    await expect(cloud.authorize(entry!.id, 'https://other.example.invalid' + path)).rejects.toThrow()
    await expect(cloud.authorize(entry!.id, origin + '/api/v1/auth/profile')).rejects.toThrow()
    session = { ...session, accountId: '10000000-0000-4000-8000-000000000002' }
    await expect(cloud.authorize(entry!.id, origin + path)).rejects.toThrow()
  })
})
