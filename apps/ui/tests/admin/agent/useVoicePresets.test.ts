import { expect, it, vi } from 'vitest'
import { useVoicePresets, type VoicePresetDraft } from '@web/views/Admin/Agent/runtime-config/useVoicePresets'

const { authFetch } = vi.hoisted(() => ({ authFetch: vi.fn() }))
vi.mock('@/stores/admin', () => ({ useAdminStore: () => ({ authFetch }) }))
vi.mock('@/i18n', () => ({ i18n: { global: { t: (key: string) => key } } }))

it('测试期间只标记被选中的语音预设，完成后清除状态', async () => {
  const draft: VoicePresetDraft = {
    id: 'preset-a', provider: 'minimax', model: 'asr-1.0', api_format: 'minimax-asr',
    base_url: 'https://api.minimax.cn', api_key: '', dashscope_service: 'qwen3-asr',
  }
  const { promise, resolve } = Promise.withResolvers<Response>()
  authFetch.mockReset()
  authFetch.mockReturnValue(promise)
  const { test, testingId } = useVoicePresets()

  const pending = test(draft)
  expect(testingId.value).toBe('preset-a')
  expect(await test({ ...draft, id: 'preset-b' })).toBe(false)
  expect(authFetch).toHaveBeenCalledTimes(1)
  resolve(Response.json({ ok: true }))
  expect(await pending).toBe(true)
  expect(testingId.value).toBeNull()
})
