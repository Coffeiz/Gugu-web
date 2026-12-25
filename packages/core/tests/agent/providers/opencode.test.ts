import { expect, it } from 'vitest'
import { adapterFor, capabilitySnapshot, opencodeModelsUrl, providerDiagnosticRequest, providerSearchSchema, searchProvider, supportsProviderSearch } from '../../../src/agent/providers/index.js'

it('opencode 策略支持按名称与域名识别，并返回各协议默认地址', () => {
  expect(adapterFor({ provider: 'opencode', model: 'claude-sonnet-4-6' }).name).toBe('opencode')
  expect(adapterFor({ provider: 'custom', base_url: 'https://opencode.ai/inference/openai/v1', model: 'gpt-5' }).name).toBe('opencode')

  const snap = capabilitySnapshot({ provider: 'opencode', model: 'gpt-5' })
  expect(snap.supported_api_formats).toEqual(['openai', 'responses', 'anthropic'])
  expect(snap.default_base_urls).toEqual({
    openai: 'https://opencode.ai/inference/openai/v1',
    responses: 'https://opencode.ai/inference/openai/v1',
    anthropic: 'https://opencode.ai/inference/anthropic/v1',
  })
})

it('opencode 模型列表地址区分标准目录、Go 订阅目录与自定义网关', () => {
  expect(opencodeModelsUrl({ provider: 'opencode', model: '' })).toBe('https://opencode.ai/inference/v1/models')
  expect(
    opencodeModelsUrl({ provider: 'opencode', api_format: 'anthropic', model: '' }),
  ).toBe('https://opencode.ai/inference/v1/models')
  expect(
    opencodeModelsUrl({ provider: 'opencode', base_url: 'https://opencode.ai/inference/go/openai/v1', model: '' }),
  ).toBe('https://opencode.ai/inference/go/v1/models')
  expect(
    opencodeModelsUrl({ provider: 'opencode', base_url: 'https://gateway.example.invalid/inference/go/openai/v1', model: '' }),
  ).toBe('https://gateway.example.invalid/inference/go/openai/v1/models')
})

it('opencode 缺少显式 api_format 时按 Anthropic URL 推断协议', () => {
  const req = providerDiagnosticRequest({
    provider: 'custom', api_key: 'oc_sk_test', base_url: 'https://opencode.ai/inference/anthropic/v1', model: 'claude-sonnet-4-6',
  }, 'completion')
  expect(req.url).toBe('https://opencode.ai/inference/anthropic/v1/messages')
  expect(req.headers.Authorization).toBe('Bearer oc_sk_test')
})

it('opencode 诊断请求在 OpenAI 与 Anthropic 协议下均携带 Bearer 鉴权', () => {
  const modelsReq = providerDiagnosticRequest({ provider: 'opencode', api_key: 'oc_sk_test', api_format: 'anthropic', model: '' }, 'models')
  expect(modelsReq.url).toBe('https://opencode.ai/inference/v1/models')
  expect(modelsReq.headers.Authorization).toBe('Bearer oc_sk_test')

  const completionReq = providerDiagnosticRequest({ provider: 'opencode', api_key: 'oc_sk_test', api_format: 'anthropic', model: 'claude-sonnet-4-6' }, 'completion')
  expect(completionReq.url).toBe('https://opencode.ai/inference/anthropic/v1/messages')
  expect(completionReq.headers.Authorization).toBe('Bearer oc_sk_test')
})

it('opencode 联网搜索调用 console/api/websearch 并使用 Bearer 鉴权', async () => {
  expect(supportsProviderSearch({ provider: 'opencode', model: 'gpt-5' })).toBe(true)
  expect(supportsProviderSearch({ provider: 'opencode', base_url: 'https://example.com/v1', model: 'gpt-5' })).toBe(false)
  expect(providerSearchSchema({ provider: 'opencode', model: 'gpt-5' })).toMatchObject({ required: ['query'] })

  let captured: { url: string; auth?: string; body?: unknown } | undefined
  const result = await searchProvider(
    { provider: 'opencode', api_key: 'oc_sk_test', model: 'gpt-5' },
    { query: 'latest Bun release notes' },
    {
      digest: () => '',
      transport: {
        async request(req) {
          captured = { url: req.url, auth: req.headers.Authorization, body: req.body }
          return {
            status: 200,
            headers: {},
            body: (async function* () { yield new TextEncoder().encode(JSON.stringify({ results: [] })) })(),
            async cancel() {},
          }
        },
      },
    },
    new AbortController().signal,
  )
  expect(result).toEqual({ results: [] })
  expect(captured).toEqual({
    url: 'https://opencode.ai/console/api/websearch',
    auth: 'Bearer oc_sk_test',
    body: { query: 'latest Bun release notes' },
  })
})
