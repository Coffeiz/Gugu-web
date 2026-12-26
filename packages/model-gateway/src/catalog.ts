import { z } from 'zod'
import { presetRef, type Capability } from './selection.js'

export const hostModelCatalog = z.object({
  defaultId: z.string().nullable(),
  items: z.array(z.object({
    id: presetRef,
    provider: z.string(), model: z.string(),
    reasoningEfforts: z.array(z.string()).optional(),
  })),
})
export type HostModelCatalog = z.infer<typeof hostModelCatalog>
export type HostModelCapability = Capability
export function combineAccountModels(host: HostModelCatalog, personal: Array<{
  id: number; model: string; provider: string; enabled: boolean; has_value: boolean; reasoningEfforts?: string[]
}>) {
  const available = personal.filter(item => item.has_value)
  const active = available.filter(item => item.enabled)
  const current = active.length === 1 ? active[0] : undefined
  const preset = catalogDefault(host.items, host.defaultId)
  return {
    defaultId: active.length > 1 ? null : current ? String(current.id) : preset,
    items: [...host.items, ...available.map(item => ({
      id: String(item.id), model: item.model || item.provider, provider: item.provider, reasoningEfforts: item.reasoningEfforts,
    }))],
  }
}

/** 默认项必须唯一，目录顺序不能改变选择，失效引用不回退到第一项。 */
export function catalogDefault(items: readonly { id: string }[], selected: string | null | undefined) {
  return selected && items.filter(item => item.id === selected).length === 1 ? selected : null
}
