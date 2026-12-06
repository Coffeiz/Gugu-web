import assert from 'node:assert/strict'
import test from 'node:test'
import { createModelSelector, ModelPresetUnavailable } from '../../src/modules/agent/llm/selection.js'

test('按指定的预设 ID 选模，被删除或未知的模型不会被替换', async () => {
  const select = createModelSelector(async () => ({
    ai: { provider: 'openai', model: 'platform-model' },
    ai_presets: { items: [
      { id: 'a', provider: 'openai', model: 'a' },
      { id: 'b', provider: 'openai', model: 'b' },
    ] },
    byokEnabled: false,
    systemPrompt: '',
    accessScopeHash: '',
  }))
  const signal = new AbortController().signal
  for (const id of ['b', 'a', 'b']) {
    const result = await select('owner', signal, `preset:${id}`)
    assert.equal(result.config.model, id)
    assert.equal(result.modelRef, `preset:${id}`)
  }
  await assert.rejects(select('owner', signal, 'preset:missing'), ModelPresetUnavailable)
})
