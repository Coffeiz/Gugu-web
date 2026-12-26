import type { ProviderConfig } from '../contracts.js'
import { failedProviderSearch, officialSearchHost, requestProviderSearch, type ProviderSearchAdapter, type SearchTarget } from '../search/http.js'
import { opencodeSearchSchema } from './search-schema.js'

const OPENCODE_WEBSEARCH_URL = 'https://opencode.ai/console/api/websearch'

function target(config: ProviderConfig): SearchTarget | null {
  return officialSearchHost(config.base_url, 'https://opencode.ai/inference/openai/v1', ['opencode.ai'])
    ? { url: OPENCODE_WEBSEARCH_URL, label: 'OpenCode 联网搜索', key: config.api_key?.trim() } : null
}

export const opencodeSearch: ProviderSearchAdapter = {
  supports: config => target(config) !== null,
  schema: () => opencodeSearchSchema,
  async search(config, args, dependencies, signal) {
    const endpoint = target(config)
    if (!endpoint) return { error: '当前模型提供方的 API 地址、格式或模型不支持联网搜索' }
    if (!endpoint.key || !/^[\x21-\x7e]+$/.test(endpoint.key)) return { error: `${endpoint.label}缺少有效 API Key` }
    try { return await requestProviderSearch(endpoint, args, dependencies, signal) }
    catch (error) { return failedProviderSearch(dependencies, error, endpoint.label) }
  },
}
