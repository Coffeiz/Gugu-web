import { lookup, providerModels } from './providerlist/catalog.js'
import { anthropicDriver, anthropicPolicy } from './anthropic/driver.js'
import { openaiDriver, openaiPolicy } from './openai/driver.js'
import { responsesDriver } from './openai/responses.js'
import { providerPolicies } from './provider-policies.js'
import { ollamaDriver } from './ollama/driver.js'
import type { ProviderConfig, ProviderPolicy, ProviderProtocol, ProtocolDriver } from './contracts.js'
import { filterReasoningConfig, genericThinkingToggleSupported, DEFAULT_REASONING } from './base.js'
import { ProviderError } from './errors.js'

const policies: Readonly<Record<string, ProviderPolicy>> = { ...providerPolicies, openai: openaiPolicy, anthropic: anthropicPolicy }
const drivers: Readonly<Record<ProviderProtocol, ProtocolDriver>> = { openai: openaiDriver, responses: responsesDriver, anthropic: anthropicDriver, ollama: ollamaDriver }
const capabilityKeys = ['thinking', 'structured_json', 'structured_schema', 'tools', 'parallel_tools', 'image', 'audio', 'video']
function capabilityOverrides(config: ProviderConfig) { return Object.fromEntries(Object.entries(config.capability_overrides ?? {}).filter(([key, item]) => capabilityKeys.includes(key) && typeof item === 'boolean')) }

/** 精确配置优先，兼容旧URL推断；只选择协议，网络授权仍由transport独立执行。 */
export function adapterFor(config: ProviderConfig): ProviderPolicy {
  const name = (config.provider ?? '').trim().toLowerCase(), url = (config.base_url ?? '').toLowerCase()
  if (['glm', 'glm-coding'].includes(name) && url.includes('bigmodel.cn') && url.includes('/api/coding/')) return providerPolicies['glm-coding']!
  if (policies[name]) return policies[name]
  if (url.includes('xiaomimimo')) return providerPolicies.mimo!
  if (url.includes('minimaxi.com')) return providerPolicies.minimax!
  if (url.includes('deepseek')) return providerPolicies.deepseek!
  if (url.includes('bigmodel.cn')) return providerPolicies[url.includes('/api/coding/') ? 'glm-coding' : 'glm']!
  if (url.includes('opencode.ai')) return providerPolicies.opencode!
  if (url.includes('ollama') || url.includes('11434')) return providerPolicies.ollama!
  return openaiPolicy
}

export function providerSelection(config: ProviderConfig): { policy: ProviderPolicy; config: ProviderConfig; driver: ProtocolDriver } {
  config = { ...config, provider: config.provider?.trim().toLowerCase(), api_format: config.api_format?.trim().toLowerCase(), model: config.model.trim() }
  const selected = adapterFor(config)
  const policy: ProviderPolicy = {
    ...selected,
    reasoningCapabilities(value, format) {
      const native = selected.reasoningCapabilities(value, format)
      const levels = lookup(value)?.reasoning
      if (levels === false) return DEFAULT_REASONING
      if (!Array.isArray(levels)) return native
      return { ...native, efforts: native.efforts.filter(level => levels.includes(level)) }
    },
    capabilities(value) {
      const native = selected.capabilities(value)
      const entry = lookup(value)
      return {
        ...native,
        ...(entry?.input && { image: entry.input.includes('image'), audio: entry.input.includes('audio'), video: entry.input.includes('video') }),
        ...(entry?.reasoning != null && { thinking: !!entry.reasoning }),
        ...(entry?.tools != null && { tools: entry.tools, parallel_tools: native.parallel_tools && entry.tools }),
        ...(entry?.structured === false && { structured_json: false, structured_schema: false }),
        ...capabilityOverrides(value),
      }
    },
  }
  const filtered = filterReasoningConfig(config, policy), protocol = policy.protocol(filtered)
  if (!drivers[protocol]) throw new ProviderError('unsupported')
  return { policy, config: filtered, driver: drivers[protocol] }
}

export function capabilitySnapshot(config: ProviderConfig) {
  const { policy, config: filtered } = providerSelection(config)
  const protocol = policy.protocol(filtered), supported = policy.supportedApiFormats(filtered)
  // 能力预览描述用户选中的公开 API 格式；Ollama 原生传输仍由运行时 protocol
  // 单独选择，避免把内部传输名当成配置表单中的 API 格式。
  const selectedApiFormat = policy.name === 'ollama' && filtered.ollama_api_mode === 'native' ? 'openai' : protocol
  const generic = genericThinkingToggleSupported(filtered, selectedApiFormat)
  const reasoning = generic ? DEFAULT_REASONING : policy.reasoningCapabilities(filtered, selectedApiFormat)
  const selectable = policy.name === 'ollama' ? ['native', ...supported.filter(item => item !== 'ollama')] : [...supported]
  const unknownCustomProvider = policy.name === 'unknown' && config.provider?.trim().toLowerCase() !== 'openai'
  const urls = Object.fromEntries(selectable.map(format => [format, unknownCustomProvider ? '' : policy.baseUrl({ ...config, base_url: undefined, api_format: format === 'native' ? undefined : format, ...(policy.name === 'ollama' ? { ollama_api_mode: format === 'native' ? 'native' : 'openai' } : {}) })]))
  return {
    provider: policy.name, model: config.model, default_base_url: unknownCustomProvider ? '' : policy.baseUrl({ ...config, base_url: undefined }),
    default_base_urls: urls, default_api_format: policy.name === 'ollama' ? 'native' : policy.capabilities(config).api_format,
    selected_api_format: selectedApiFormat, supported_api_formats: [...supported],
    selectable_api_formats: selectable,
    api_format_source: ['local', 'ollama'].includes(policy.name) ? 'user_selectable' : 'provider_declared',
    reasoning_modes: [...reasoning.modes], reasoning_efforts: [...reasoning.efforts],
    supports_adaptive_thinking: reasoning.supports_adaptive_thinking,
    generic_thinking_toggle_supported: generic,
    ...policy.capabilities(config), overrides: capabilityOverrides(config),
  }
}

export function providerCapabilityPreview(config: ProviderConfig) {
  const entry = lookup(config)
  return {
    ...capabilitySnapshot(config),
    provider_models: providerModels(config),
    ...(entry && { model_ref: entry.ref, context_limit: entry.context, output_limit: entry.output }),
  }
}

// 聊天只开放当前协议明确支持的分档，不把开关模拟成强度。
export function chatReasoningOptions(config: ProviderConfig) {
  const caps = capabilitySnapshot(config)
  const efforts = caps.reasoning_efforts.filter(value => value !== 'none')
  return efforts.length && (!caps.reasoning_modes.length || caps.reasoning_modes.includes('adaptive'))
    ? { reasoningEfforts: efforts } : {}
}

export function withChatReasoning(config: ProviderConfig, effort: unknown): ProviderConfig {
  if (typeof effort !== 'string' || !chatReasoningOptions(config).reasoningEfforts?.includes(effort)) return config
  return { ...config, thinking: 'adaptive', reasoning_effort: effort }
}
