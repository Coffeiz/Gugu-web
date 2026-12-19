import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createProviderCapabilityPreview } from '../../../src/byok/capabilities-preview.js'
import { chatReasoningOptions, providerCapabilityPreview, providerSelection, withChatReasoning } from '../../../src/agent/providers/registry.js'
import { listProviderModels } from '../../../src/agent/providers/diagnostics.js'
import { project } from '../../../src/agent/providers/providerlist/update.js'

describe('ProviderList 供应项与模型能力', () => {
  it('手动获取 MiniMax 目录只返回厂商接口实际结果', async () => {
    const config = { provider: 'minimax', model: '', api_format: 'anthropic', api_key: 'synthetic' }
    const result = await listProviderModels(config, {
      digest: () => '',
      transport: { async request(request) {
        expect(request.url).toBe('https://api.minimax.cn/anthropic/v1/models')
        return { status: 200, headers: {}, cancel() {}, body: (async function* () {
          yield new TextEncoder().encode('{"data":[{"id":"account-only"}]}')
        })() }
      } },
    }, new AbortController().signal)
    expect(result).toEqual([{ id: 'account-only' }])
  })

  it.each(['openai', 'anthropic', 'deepseek', 'minimax', 'glm', 'glm-coding', 'qwen', 'mimo'])('%s 未填模型时双端提供同一离线列表', provider => {
    const config = { provider, model: '' }
    const preview = providerCapabilityPreview(config)
    expect(preview.provider_models.length).toBeGreaterThan(0)
    expect(createProviderCapabilityPreview(() => true)(config)).toEqual(preview)
  })

  it('按供应商和供应项精确关联，强度能传入实际协议参数', () => {
    const config = { provider: 'minimax', model: 'DeepSeek-Flash', api_format: 'anthropic' }
    expect(providerCapabilityPreview(config)).toMatchObject({ model_ref: 'deepseek/deepseek-v4-1-flash-1214', image: true })
    expect(chatReasoningOptions(config).reasoningEfforts).toContain('medium')
    const selected = providerSelection(withChatReasoning(config, 'medium'))
    expect(selected.policy.parameters(selected.config, 'anthropic', 'chat')).toEqual({ output_config: { effort: 'medium' } })
    expect(providerCapabilityPreview({ ...config, provider: 'deepseek' }).model_ref).toBeUndefined()
    expect(providerCapabilityPreview({ ...config, provider: 'local' }).provider_models).toEqual([])
    expect(providerCapabilityPreview({ provider: 'openai', model: '', base_url: 'https://custom.example/v1' }).provider_models).toEqual([])
  })

  it('按 ref 更新，供应项上限优先，不猜测其他供应商的同名模型，拒绝损坏数据', () => {
    const header = { schema_version: '1.0.0' as const, data_version: '20261218.1' }
    const models = JSON.stringify({ ...header, models: [{ type: 'chat', id: 'demo/test', limits: { context: 123 }, capabilities: { reasoning: ['low'] } }, { type: 'speech', limits: { output: 0 } }] })
    const item = { type: 'chat', status: 'active', service_id: 'cn', id: 'demo' }
    const offerings = JSON.stringify({ ...header, items: [
      { ...item, provider_id: 'minimax', model_ref: 'demo/test', limits: { context: 100 } },
      { ...item, provider_id: 'deepseek' },
    ] })
    const files = Object.entries({ models, offerings }).map(([name, raw]) => ({
      path: '/v1/' + name + '.json', bytes: Buffer.byteLength(raw), sha256: 'sha256:' + createHash('sha256').update(raw).digest('hex'),
    }))
    const data = { models, offerings, checked: 0, manifest: { ...header, files } }
    const entries = project(data).filter(entry => entry.id === 'demo')
    expect(entries[0]).toMatchObject({ provider: 'minimax', context: 100, reasoning: ['low'] })
    expect(entries[1]?.reasoning).toBeUndefined()
    expect(() => project({ ...data, offerings: offerings + ' ' })).toThrow()
  })
})
