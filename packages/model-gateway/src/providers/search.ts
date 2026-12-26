import type { JsonObject, ProviderConfig } from './contracts.js'
import type { ProviderSearchAdapter, ProviderSearchDependencies } from './search/http.js'
import { deepseekSearch } from './deepseek/search.js'
import { glmSearch } from './glm/search.js'
import { minimaxSearch } from './minimax/search.js'
import { mimoSearch } from './mimo/search.js'
import { ollamaSearch } from './ollama/search.js'
import { opencodeSearch } from './opencode/search.js'
import { qwenSearch } from './qwen/search.js'

const searchAdapters: Readonly<Record<string, ProviderSearchAdapter>> = Object.freeze({
  minimax: minimaxSearch,
  qwen: qwenSearch,
  glm: glmSearch,
  deepseek: deepseekSearch,
  mimo: mimoSearch,
  ollama: ollamaSearch,
  opencode: opencodeSearch,
})

function adapterForSearch(config: ProviderConfig): ProviderSearchAdapter | undefined {
  return searchAdapters[(config.provider || '').trim().toLowerCase()]
}

/** 只负责选择当前 Provider 的原生搜索适配器；不统一改写各家的参数格式。 */
export const supportsProviderSearch = (config: ProviderConfig): boolean => adapterForSearch(config)?.supports(config) ?? false
export function providerSearchSchema(config: ProviderConfig): JsonObject {
  const schema = adapterForSearch(config)?.schema(config) ?? { type: 'object', properties: {}, additionalProperties: false }
  return structuredClone(schema)
}
function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 厂商原生搜索 Schema 只用这些关键字。公开声明与校验共用同一份快照。 */
export function matchesNativeSearchSchema(schema: unknown, value: unknown): boolean {
  if (!object(schema)) return false
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) return false
  if (Array.isArray(schema.type)) return schema.type.some(type => matchesNativeSearchSchema({ ...schema, type }, value))
  switch (schema.type) {
    case 'null': return value === null
    case 'object': {
      if (!object(value)) return false
      const properties = object(schema.properties) ? schema.properties : {}
      if (Array.isArray(schema.required) && schema.required.some(key => typeof key !== 'string' || !Object.hasOwn(value, key))) return false
      return Object.entries(value).every(([key, item]) => Object.hasOwn(properties, key)
        ? matchesNativeSearchSchema(properties[key], item)
        : schema.additionalProperties !== false)
    }
    case 'array': return Array.isArray(value)
      && (typeof schema.minItems !== 'number' || value.length >= schema.minItems)
      && (typeof schema.maxItems !== 'number' || value.length <= schema.maxItems)
      && value.every(item => matchesNativeSearchSchema(schema.items, item))
    case 'string': {
      if (typeof value !== 'string') return false
      const length = [...value].length
      return (typeof schema.minLength !== 'number' || length >= schema.minLength)
        && (typeof schema.maxLength !== 'number' || length <= schema.maxLength)
        && (typeof schema.pattern !== 'string' || new RegExp(schema.pattern, 'u').test(value))
    }
    case 'integer': return typeof value === 'number' && Number.isInteger(value)
      && (typeof schema.minimum !== 'number' || value >= schema.minimum)
      && (typeof schema.maximum !== 'number' || value <= schema.maximum)
    case 'boolean': return typeof value === 'boolean'
    default: return false
  }
}

export async function searchProvider(config: ProviderConfig, args: JsonObject, dependencies: ProviderSearchDependencies, signal: AbortSignal): Promise<JsonObject> {
  const adapter = adapterForSearch(config)
  if (!adapter) return { error: '当前模型提供方尚未实现联网搜索' }
  return adapter.search(config, args, dependencies, signal)
}

export {
  MAX_SEARCH_ARRAY_ITEMS, MAX_SEARCH_RESPONSE_BYTES, MAX_SEARCH_RESULT_BYTES, MAX_SEARCH_TEXT_CHARS, limitSearchResult,
} from './search/limits.js'
export { failedProviderSearch, officialSearchHost, pauseSearchRetry, readSearchResponse, requestProviderSearch } from './search/http.js'
export type { ProviderSearchAdapter, ProviderSearchDependencies, SearchTarget } from './search/http.js'
