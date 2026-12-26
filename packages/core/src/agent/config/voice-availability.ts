import { DEEPSEEK_ASR_MODEL } from '@gugu/model-gateway/providers/deepseek/asr'

export interface VoiceAvailabilitySettings {
  readonly model?: unknown
  readonly api_format?: unknown
  readonly dashscope_service?: unknown
}

/** 根据语音配置判断模型是否可用。 */
export function supportsConfiguredVoiceModel(settings: VoiceAvailabilitySettings | null | undefined): boolean {
  const model = typeof settings?.model === 'string' ? settings.model.trim() : ''
  if (!model) return false
  const format = typeof settings?.api_format === 'string' && settings.api_format.trim()
    ? settings.api_format.trim().toLowerCase() : 'openai'
  if (format === 'dashscope') {
    const service = typeof settings?.dashscope_service === 'string' && settings.dashscope_service.trim()
      ? settings.dashscope_service.trim().toLowerCase() : 'qwen3-asr'
    return ['qwen3-asr', 'qwen-audio', 'fun-asr'].includes(service)
  }
  if (format === 'minimax-asr') return model === 'asr-1.0'
  if (format === 'deepseek-asr') return model === DEEPSEEK_ASR_MODEL
  return format === 'openai'
}

export function createVoiceAvailabilityReader(readSettings: (ownerId: string) => Promise<VoiceAvailabilitySettings>) {
  return async (ownerId: string): Promise<boolean> => supportsConfiguredVoiceModel(await readSettings(ownerId))
}
