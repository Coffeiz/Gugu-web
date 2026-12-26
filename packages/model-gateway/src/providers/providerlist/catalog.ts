import type { ProviderConfig } from '../contracts.js'
import { seed } from './seed.js'

export interface Entry {
  provider: string
  service: string
  id: string
  ref: string
  context?: number
  output?: number
  input?: string[]
  reasoning?: boolean | string[]
  tools?: boolean
  structured?: boolean
}

const providers = new Map(Object.entries({
  openai: 'openai', anthropic: 'anthropic', minimax: 'minimax', deepseek: 'deepseek',
  glm: 'zhipu', 'glm-coding': 'zhipu', mimo: 'xiaomi', qwen: 'alibaba',
}))
const international = new Set(['api.minimax.io', 'dashscope-intl.aliyuncs.com', 'api.z.ai'])
let directory = index(seed)

function index(entries: Entry[]) {
  const groups = new Map<string, Map<string, Entry>>()
  for (const entry of entries) {
    const key = entry.provider + '/' + entry.service
    const group = groups.get(key) ?? new Map<string, Entry>()
    group.set(entry.id, entry)
    groups.set(key, group)
  }
  return groups
}

export function installCatalog(entries: Entry[]) { directory = index(entries) }

function group(config: ProviderConfig) {
  const provider = providers.get(config.provider?.trim().toLowerCase() ?? '')
  if (!provider) return
  let host = ''
  if (config.base_url?.trim()) {
    try { host = new URL(config.base_url).hostname } catch { return }
  }
  const global = provider === 'openai' || provider === 'anthropic'
  if (global && host && host !== 'api.' + provider + '.com' && !config.managed_reasoning) return
  const overseasWorkspace = provider === 'alibaba' && /\.(ap-southeast-1|ap-northeast-1|eu-central-1|us-east-1|cn-hongkong)\.maas\.aliyuncs\.com$/.test(host)
  return directory.get(provider + (global || international.has(host) || overseasWorkspace ? '/global' : '/cn'))
}

export function lookup(config: ProviderConfig) { return group(config)?.get(config.model.trim()) }
export function providerModels(config: ProviderConfig) { return [...(group(config)?.keys() ?? [])] }
