import { expect, it } from 'vitest'
import { MODEL_PROVIDERS } from '@/utils/modelProviders'
import { applyLlmPresetProvider, newLlmPresetDraft } from '@web/views/Admin/Agent/llm/presetDraft'

it('切换到 MiniMax 时在收到能力预览前填入接口地址和模型名', () => {
  const draft = newLlmPresetDraft({ base_url: 'https://previous.example.invalid', model: 'previous-model' })
  const provider = MODEL_PROVIDERS.find(item => item.value === 'minimax')!

  applyLlmPresetProvider(draft, { ...provider, key: provider.value })

  expect(draft).toMatchObject({
    provider: 'minimax',
    base_url: 'https://api.minimax.cn/anthropic',
    model: provider.model,
  })
})
