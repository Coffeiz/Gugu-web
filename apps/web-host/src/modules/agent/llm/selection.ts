import type { ProviderConfig } from '@gugu/model-gateway/providers'

export interface ModelPreset extends ProviderConfig { readonly id: string }
export class ModelPresetUnavailable extends Error {}
export interface ModelSettingsSnapshot {
  readonly ai: ProviderConfig
  readonly ai_presets?: { readonly initialRef?: string; readonly items?: readonly ModelPreset[] }
  readonly byokEnabled: boolean
  readonly systemPrompt: string
  /** 入队时冻结的上下文 scope key，供恢复时和可信选择策略逐项比较。 */
  readonly contextScopeKey?: string
  /** 服务端生成的不可逆范围标识，权限、模型配置和凭据版本变化时必须更新。 */
  readonly accessScopeHash: string
}

export function createModelSelector(read: (ownerId: string, signal: AbortSignal) => Promise<ModelSettingsSnapshot>) {
  return async (ownerId: string, signal: AbortSignal, ref?: string) => {
    const settings = await read(ownerId, signal)
    signal.throwIfAborted()
    ref ??= settings.ai_presets?.initialRef ?? 'active'
    const model = ref === 'active'
      ? settings.ai
      : settings.ai_presets?.items?.find(item => ref === `preset:${item.id}`)
    if (!model) throw new ModelPresetUnavailable('模型预设不存在')
    return {
      config: structuredClone(model),
      modelRef: ref,
      systemPrompt: settings.systemPrompt,
      byokEnabled: settings.byokEnabled,
      contextScopeKey: settings.contextScopeKey,
      accessScopeHash: settings.accessScopeHash,
      localDeployment: settings.ai.deployment_mode === 'local',
      release() {},
    }
  }
}
