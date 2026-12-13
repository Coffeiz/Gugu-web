import { expect, it, vi } from 'vitest'
import { useImagePresets } from '@web/views/Admin/Agent/runtime-config/useImagePresets'

const { authFetch } = vi.hoisted(() => ({ authFetch: vi.fn() }))
vi.mock('@/stores/admin', () => ({ useAdminStore: () => ({ authFetch }) }))
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))

const destination = {
  provider: 'minimax',
  base_url: 'https://api.minimax.cn',
  model: 'MiniMax-H3-Image',
} as const
const preset = {
  ...destination,
  id: '00000000-0000-4000-8000-000000000001',
  has_api_key: true,
}

it.each([
  {
    name: '已保存预设',
    draft: { ...preset, api_key: '' },
    expected: { ...destination, preset_id: preset.id, api_key: '' },
  },
  {
    name: '未保存的海外草稿',
    draft: { ...destination, base_url: 'https://api.minimax.io', api_key: 'synthetic-key' },
    expected: { ...destination, base_url: 'https://api.minimax.io', api_key: 'synthetic-key' },
  },
])('测试$name时只提交探针所需字段，并显示凭据检查结果', async ({ draft, expected }) => {
  const message = 'MiniMax 凭据验证通过'
  authFetch.mockReset()
  authFetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true, message }) })
  const { test, notice } = useImagePresets()

  expect(await test(draft)).toBe(true)
  expect(authFetch).toHaveBeenCalledExactlyOnceWith('/api/v1/admin/agent/image-presets/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: expect.any(String),
  })
  expect(JSON.parse(authFetch.mock.calls[0]![1].body)).toEqual(expected)
  expect(notice.value).toBe(message)
})
