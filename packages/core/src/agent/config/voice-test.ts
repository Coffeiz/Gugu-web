import { createHash } from 'node:crypto'
import { redactToolError } from '../core.js'
import { classifyProviderError, ProviderError } from '@gugu/model-gateway/providers/errors'
import { minimaxErrorDetails } from '@gugu/model-gateway/providers/minimax/errors'
import { transcribeMiniMax } from '@gugu/model-gateway/providers/minimax/asr'
import { transcribeCompatibleAsr, type CompatibleAsrDependencies, type ProviderTransport } from '@gugu/model-gateway/providers'
import { createNodeProviderProbeTransport } from '@gugu/model-gateway/providers/transport/node'
import { DEEPSEEK_ASR_MODEL, deepseekAsrEndpoint } from '@gugu/model-gateway/providers/deepseek/asr'
import { dashscopeAsrServiceForModel } from '@gugu/model-gateway/providers/qwen/asr'

export interface VoiceTestSettings {
  readonly provider?: string
  readonly api_key?: string
  readonly base_url?: string
  readonly model?: string
  readonly api_format?: string
  readonly dashscope_service?: string
}

export interface AdminVoiceTestInput extends VoiceTestSettings {
  readonly use_config?: boolean
}

export interface VoiceProbeInput extends VoiceTestSettings {
  readonly api_key: string
  readonly base_url: string
  readonly model: string
  readonly api_format: string
  readonly dashscope_service: string
}

export type VoiceProbeResult =
  | { readonly ok: true; readonly transcript: string | null }
  | { readonly ok: false; readonly status: number; readonly detail?: string; readonly message?: string; readonly message_key?: string; readonly message_params?: Record<string, unknown> }

export interface AdminVoiceTestResult {
  readonly ok: boolean
  readonly message: string
  readonly message_key?: string
  readonly message_params?: Record<string, unknown>
}

export class VoicePresetTestError extends Error {
  constructor(readonly statusCode: 404 | 422, message: string) { super(message) }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** 从 Host 已读取的运行配置中选择 语音服务实际消费的活动预设。 */
export function activeVoiceTestSettings(document: unknown): VoiceTestSettings {
  if (!isRecord(document) || !isRecord(document.voice_presets)) return {}
  const presets = document.voice_presets
  if (typeof presets.active_id !== 'string' || !Array.isArray(presets.items)) return {}
  const active = presets.items.find(item => isRecord(item) && item.id === presets.active_id)
  if (!isRecord(active)) return {}
  return {
    provider: text(active.provider).toLowerCase() || undefined,
    api_key: text(active.api_key),
    base_url: text(active.base_url),
    model: text(active.model),
    api_format: text(active.api_format).toLowerCase() || 'openai',
    dashscope_service: text(active.dashscope_service).toLowerCase() || 'qwen3-asr',
  }
}

/** 校验语音预设的密钥归属和模型产品线。 */
export function resolveVoicePresetTest(document: unknown, input: AdminVoiceTestInput & {
  readonly provider: string
  readonly base_url?: string
  readonly api_key?: string
  readonly model: string
  readonly api_format: string
  readonly preset_id: string
}): VoiceProbeInput {
  const expected = input.provider === 'qwen' ? ['dashscope', 'openai']
    : input.provider === 'minimax' ? ['minimax-asr'] : input.provider === 'deepseek' ? ['deepseek-asr'] : ['openai']
  if (!expected.includes(input.api_format))
    throw new VoicePresetTestError(422, '语音服务商与 API 格式不匹配')

  let api_key = input.api_key || ''
  if (!api_key && input.preset_id) {
    const root = isRecord(document) && isRecord(document.voice_presets) ? document.voice_presets : undefined
    const items = root && Array.isArray(root.items) ? root.items : []
    const preset = items.find(item => isRecord(item) && item.id === input.preset_id)
    if (!isRecord(preset)) throw new VoicePresetTestError(404, '语音模型配置不存在')
    const savedProvider = text(preset.provider)
    const savedBaseUrl = text(preset.base_url)
    if (text(preset.api_key) && (savedProvider !== input.provider || savedBaseUrl.replace(/\/+$/, '') !== text(input.base_url).replace(/\/+$/, '')))
      throw new VoicePresetTestError(422, '服务商或地址已变更，请重新填写 API Key')
    api_key = text(preset.api_key)
  }
  let dashscope_service = input.dashscope_service || 'qwen3-asr'
  if (input.api_format === 'dashscope') {
    try {
      // 与 Admin BYOK 和运行时共用按模型前缀选择原生产品线的规则。
      dashscope_service = requireDashscopeService(input.model)
    } catch (error) {
      throw new VoicePresetTestError(422, error instanceof Error ? error.message : '百炼原生语音模型无效')
    }
  }
  return {
    provider: input.provider,
    api_key,
    base_url: input.base_url || '',
    model: input.model,
    api_format: input.api_format,
    dashscope_service,
  }
}

function requireDashscopeService(model: string): string {
  // Lazy-free module dependency keeps all DashScope family selection in Core providers.
  return dashscopeAsrServiceForModel(model)
}

/** 语音测试共用的配置优先级、格式规则和响应。 */
export function createAdminVoiceConnectionTest(dependencies: {
  readSettings(): VoiceTestSettings
  probe(input: VoiceProbeInput): Promise<VoiceProbeResult>
}) {
  return async (input: AdminVoiceTestInput): Promise<AdminVoiceTestResult> => {
    const settings = input.use_config === false ? {} : dependencies.readSettings()
    const choose = (field: keyof VoiceTestSettings): string => {
      const value = input[field]
      return typeof value === 'string' && value.length > 0 ? value : text(settings[field])
    }
    const api_format = (choose('api_format') || 'openai').trim().toLowerCase()
    const model = choose('model').trim()
    const base_url = choose('base_url').trim()
    const api_key = typeof input.api_key === 'string' && input.api_key && input.api_key !== '****'
      ? input.api_key : text(settings.api_key)
    const dashscopeValue = input.dashscope_service === undefined
      ? 'qwen3-asr' : input.dashscope_service || settings.dashscope_service || 'qwen3-asr'
    const dashscope_service = text(dashscopeValue).toLowerCase()
    const provider = text(settings.provider).toLowerCase() || (api_format === 'dashscope' ? 'qwen' : api_format === 'minimax-asr' ? 'minimax' : api_format === 'deepseek-asr' ? 'deepseek' : 'openai')

    if (!model || (!base_url && !['minimax-asr', 'deepseek-asr'].includes(api_format)))
      return { ok: false, message: '请先填写模型名和 Base URL' }
    if (!['openai', 'dashscope', 'minimax-asr', 'deepseek-asr'].includes(api_format))
      return { ok: false, message: '语音 API 格式暂不支持' }
    if (api_format === 'deepseek-asr') {
      if (model !== DEEPSEEK_ASR_MODEL) return { ok: false, message: 'DeepSeek ASR 模型无效' }
      try { deepseekAsrEndpoint(base_url) } catch { return { ok: false, message: 'DeepSeek ASR 仅支持官方接口' } }
    }
    if (api_format === 'minimax-asr' && model !== 'asr-1.0')
      return { ok: false, message: 'MiniMax ASR 当前只支持 asr-1.0' }
    if (api_format === 'dashscope' && !['qwen3-asr', 'qwen-audio', 'fun-asr'].includes(dashscope_service))
      return { ok: false, message: '百炼产品线只支持 Qwen3 ASR、Qwen-Audio 3.0 或 Fun-ASR' }

    const result = await dependencies.probe({ provider, api_key, base_url, model, api_format, dashscope_service })
    if (!result.ok) {
      if (result.message_key) return {
        ok: false, message: result.message || '语音测试失败', message_key: result.message_key,
        ...(result.message_params ? { message_params: result.message_params } : {}),
      }
      if (result.message) return { ok: false, message: result.message }
      const detail = result.detail?.trim()
      return { ok: false, message: `测试失败：HTTP ${result.status}${detail ? `：${detail}` : ''}` }
    }
    if (result.transcript === null) return { ok: false, message: '语音模型未配置' }
    return { ok: true, message: '连接正常（静音测试已收到响应）' }
  }
}

export interface AdminVoiceProbeOptions {
  readonly includeUpstreamDetail?: boolean
  readonly createTransport?: () => ProviderTransport & { close?(): Promise<void> }
}

function silentWav(): Uint8Array {
  const sampleRate = 16_000, frames = sampleRate
  const wav = Buffer.alloc(44 + frames * 2)
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(sampleRate, 24); wav.writeUInt32LE(sampleRate * 2, 28)
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(frames * 2, 40)
  return wav
}

function upstreamText(body: string, apiKey: string): string {
  try {
    const value = JSON.parse(body) as { error?: { message?: unknown }; message?: unknown }
    let message = typeof value.error?.message === 'string' ? value.error.message : typeof value.message === 'string' ? value.message : ''
    if (apiKey) message = message.replaceAll(apiKey, '‹密钥已隐藏›')
    return message ? redactToolError(message).replace(/https?:\/\/[^\s'"<>]+/gi, '‹地址已隐藏›').slice(0, 300) : ''
  } catch { return '' }
}

/** 管理员配置的语音诊断使用共享 ASR 协议和生产安全传输，不读取用户凭据。 */
export function createAdminVoiceProbe(environment: NodeJS.ProcessEnv, options: AdminVoiceProbeOptions = {}) {
  return async (input: VoiceProbeInput): Promise<VoiceProbeResult> => {
    const transport = options.createTransport?.() ?? createNodeProviderProbeTransport(environment, true)
    let responseBody = ''
    let responseStatus: number | undefined
    let requestUrl: string | undefined
    const dependencies = {
      transport,
      digest: (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
      diagnose(code: string, value: unknown) {
        if (code !== 'provider_http' || !value || typeof value !== 'object') return
        const event = value as { body?: unknown; status?: unknown; url?: unknown }
        responseBody = typeof event.body === 'string' ? event.body : event.body === undefined ? '' : JSON.stringify(event.body)
        if (typeof event.status === 'number') responseStatus = event.status
        if (typeof event.url === 'string') requestUrl = event.url
      },
    }
    const config = { ...input, timeout_ms: 15_000 }
    try {
      const media = [{ type: 'audio', mime: 'audio/wav', ext: 'wav', duration: 1, raw: silentWav() }]
      const transcript = input.api_format === 'minimax-asr'
        ? await transcribeMiniMax(media, config, {
          ...dependencies,
          probeAudioDuration: async () => 1,
          toWav: async () => null,
        }, AbortSignal.timeout(15_000), { raiseErrors: true })
        : await transcribeCompatibleAsr(media, config, { ...dependencies, toWav: async () => null } satisfies CompatibleAsrDependencies,
          AbortSignal.timeout(15_000), { raiseErrors: true })
      return { ok: true, transcript }
    } catch (error) {
      const classified = classifyProviderError(error, { providerUrl: requestUrl })
      const status = responseStatus ?? (error instanceof ProviderError ? error.options.status : classified.options.status) ?? 0
      if (input.api_format === 'minimax-asr') {
        const vendor = minimaxErrorDetails({ body: responseBody ? safeJson(responseBody) : undefined, url: requestUrl, status })
        if (vendor) return { ok: false, status, message: vendor.summary, message_key: vendor.description_key,
          message_params: { code: vendor.code, request_id: vendor.request_id } }
      }
      if (status) return { ok: false, status, detail: options.includeUpstreamDetail === false ? '' : upstreamText(responseBody, input.api_key) }
      return { ok: false, status: 0, message: classified.code === 'unsupported'
        ? '语音 API 格式暂不支持' : '无法连接语音识别服务，请检查 Base URL、模型和 API Key' }
    } finally {
      await transport.close?.()
    }
  }
}

function safeJson(value: string): unknown {
  try { return JSON.parse(value) } catch { return undefined }
}
