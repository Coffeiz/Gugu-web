import { createPolicy, DEFAULT_REASONING } from '../base.js'
import type { ProviderConfig, ProviderProtocol } from '../contracts.js'
import * as shared from '../policy-utils.js'

const OPENCODE_INFERENCE_BASE = 'https://opencode.ai/inference'

function opencodeProtocol(config: ProviderConfig): ProviderProtocol {
  if (config.api_format?.trim()) return shared.protocol(config)
  return (config.base_url ?? '').toLowerCase().includes('/anthropic') ? 'anthropic' : 'openai'
}

function opencodeDefaultBaseUrl(config: ProviderConfig): string {
  return opencodeProtocol(config) === 'anthropic'
    ? `${OPENCODE_INFERENCE_BASE}/anthropic/v1`
    : `${OPENCODE_INFERENCE_BASE}/openai/v1`
}

/** OpenCode 模型列表接口位于 /inference/v1/models（或 Go 订阅的 /inference/go/v1/models）。 */
export function opencodeModelsUrl(config: ProviderConfig): string {
  const base = shared.baseUrl(config, opencodeDefaultBaseUrl(config))
  try {
    const parsed = new URL(base)
    if (
      parsed.protocol === 'https:'
      && parsed.hostname === 'opencode.ai'
      && (!parsed.port || parsed.port === '443')
      && !parsed.username && !parsed.password && !parsed.search && !parsed.hash
    ) {
      return parsed.pathname.includes('/inference/go')
        ? `${OPENCODE_INFERENCE_BASE}/go/v1/models`
        : `${OPENCODE_INFERENCE_BASE}/v1/models`
    }
  } catch { /* 回退到用户配置基址 */ }
  return `${base.replace(/\/+$/, '')}/models`
}

export const opencodePolicy = createPolicy('opencode', {
  capabilities: () => shared.cap({
    api_format: 'openai',
    cache_mode: 'active',
    thinking: true,
    structured_json: true,
    tools: true,
  }),
  supportedApiFormats: () => ['openai', 'responses', 'anthropic'],
  protocol: opencodeProtocol,
  baseUrl: config => shared.baseUrl(config, opencodeDefaultBaseUrl(config)),
  headers: (config): Readonly<Record<string, string>> => {
    const key = config.api_key?.trim()
    return key ? { Authorization: `Bearer ${key}` } : {}
  },
  explicitCache: () => false,
  reasoningCapabilities: () => DEFAULT_REASONING,
  parameters: () => ({}),
})
