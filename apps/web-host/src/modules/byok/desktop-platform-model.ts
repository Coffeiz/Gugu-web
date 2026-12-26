import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { stableJson } from '@gugu/core/agent'
import { desktopPlatformRefPattern } from '@gugu/model-gateway/desktop-inference'
import { readConfigOverride } from '../../adapters/config/config-override-file.js'
import { resolvePlatformModelSettings } from '../agent/llm/platform.js'
import { createModelSelector } from '../agent/llm/selection.js'

function slot(ref: string) {
  return createHash('sha256').update(ref).digest('hex').slice(0, 12)
}

export class DesktopPlatformModelUnavailable extends Error {
  readonly statusCode = 409
  constructor() { super('服务器模型绑定已变更，请重新发起') }
}

/** 共用 Web 模型选择逻辑，代理只返回账号绑定的版本标识。 */
export function createDesktopPlatformModel(configPath: string, env: NodeJS.ProcessEnv, secret: string) {
  const select = createModelSelector(async () => ({
    ...resolvePlatformModelSettings(readConfigOverride(configPath), env), systemPrompt: '', accessScopeHash: '',
  }))
  return async (owner: string, signal: AbortSignal, ref?: string, selected?: string) => {
    const match = ref ? desktopPlatformRefPattern.exec(ref) : null
    let modelRef = selected
    if (ref) {
      const settings = resolvePlatformModelSettings(readConfigOverride(configPath), env)
      modelRef = ['active', ...(settings.ai_presets.items ?? []).map(item => 'preset:' + item.id)].find(id => slot(id) === match?.[1])
      if (!modelRef) throw new DesktopPlatformModelUnavailable()
    }
    const bound = await select(owner, signal, modelRef)
    try {
      const signature = createHmac('sha256', secret).update(stableJson(['desktop-platform-v1', owner, bound.modelRef, bound.config])).digest('hex').slice(0, 36)
      const expected = `host_${slot(bound.modelRef)}_${signature}`
      if (ref && (ref.length !== expected.length || !timingSafeEqual(Buffer.from(ref), Buffer.from(expected))))
        throw new DesktopPlatformModelUnavailable()
      return { ...bound, ref: expected }
    } catch (error) {
      bound.release()
      throw error
    }
  }
}
