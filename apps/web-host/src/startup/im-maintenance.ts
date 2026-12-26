import { DEFAULT_LLM_CONTEXT_TOKENS, DEFAULT_LLM_OUTPUT_TOKENS } from '@gugu/core/contracts'
import type { ProviderConfig } from '@gugu/model-gateway/providers'
import { readConfigOverride } from '../adapters/config/config-override-file.js'
import { objectSetting } from './settings.js'

export function imMaintenanceProviderConfig(environment: NodeJS.ProcessEnv, path: string): ProviderConfig {
  const values = objectSetting(readConfigOverride(path).ai)
  const text = (key: string, envKey: string, fallback: string) => environment[envKey] ?? String(values[key] ?? fallback)
  const integer = (key: string, envKey: string, fallback: number) => {
    const raw = environment[envKey] === undefined ? values[key] : environment[envKey]
    if (raw === undefined || raw === null || raw === '') return fallback
    const parsed = Number(raw)
    if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error('IM 记忆维护模型配置无效')
    return parsed
  }

  return {
    provider: text('provider', 'AI__PROVIDER', 'qwen'),
    api_key: text('api_key', 'AI__API_KEY', ''),
    base_url: text('base_url', 'AI__BASE_URL', 'https://dashscope.aliyuncs.com/compatible-mode/v1'),
    model: text('model', 'AI__MODEL', 'qwen-max'),
    api_format: text('api_format', 'AI__API_FORMAT', ''),
    thinking: text('thinking', 'AI__THINKING', ''),
    reasoning_effort: text('reasoning_effort', 'AI__REASONING_EFFORT', ''),
    ollama_mode: text('ollama_mode', 'AI__OLLAMA_MODE', 'local'),
    ollama_api_mode: text('ollama_api_mode', 'AI__OLLAMA_API_MODE', 'native'),
    max_tokens: integer('max_tokens', 'AI__MAX_TOKENS', DEFAULT_LLM_OUTPUT_TOKENS),
    context_tokens: integer('context_tokens', 'AI__CONTEXT_TOKENS', DEFAULT_LLM_CONTEXT_TOKENS),
    timeout_ms: 300_000,
    ...(objectSetting(values.capability_overrides) ? { capability_overrides: values.capability_overrides as Record<string, boolean> } : {}),
  }
}
