import { classifyProviderError, ProviderError, throwIfCancelled } from '../errors.js'
import { strip } from '../../../shared/values.js'
import type { ProviderConfig } from '../contracts.js'
import { byteSource, multipartBody, VendorMediaError } from '../media.js'
import { endpoint, requestJson } from '../http.js'
import { adapterFor } from '../registry.js'
import { normalizedApiKey } from '../diagnostics.js'
import { observe, record } from '../values.js'
import { decodeAsrBase64, prepareCompatibleAudioParts, requestCompatibleAsr, type AsrMedia, type CompatibleAsrDependencies } from '../asr/shared.js'

/** 官方文件转写和兼容聊天转写使用不同的接口。 */
export function isOpenAiFileAsr(model: string, baseUrl?: string): boolean {
  return /^gpt-(?:4o-(?:mini-)?transcribe|transcribe)(?:-|$)|^whisper-1$/.test(model.trim())
    && (!baseUrl || baseUrl.trim().replace(/\/+$/, '') === 'https://api.openai.com/v1')
}

async function transcribeOpenAiFiles(media: readonly AsrMedia[], config: ProviderConfig, dependencies: CompatibleAsrDependencies,
  signal: AbortSignal): Promise<string> {
  const key = normalizedApiKey(config.api_key ?? '')
  if (!key) throw new ProviderError('authentication')
  const transcripts: string[] = []
  for (const item of media) {
    throwIfCancelled(signal)
    if (item.type !== 'audio' || !item.raw && !item.b64) continue
    const raw = item.raw ?? decodeAsrBase64(item.b64!)
    const mime = (item.mime ?? '').toLowerCase()
    const mp3 = mime === 'audio/mpeg' || mime === 'audio/mp3'
    const upload = mp3 || mime === 'audio/wav' || mime === 'audio/x-wav' ? raw : await dependencies.toWav(raw, signal)
    if (!upload) throw new VendorMediaError('asr_conversion')
    if (upload.byteLength > 25 * 1024 * 1024) throw new VendorMediaError('openai_asr_size_limit')
    const boundary = `gugu_asr_${crypto.randomUUID().replace(/-/g, '')}`
    const payload = await requestJson(dependencies, {
      url: 'https://api.openai.com/v1/audio/transcriptions', method: 'POST', timeoutMs: config.timeout_ms,
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      body: multipartBody({ model: config.model, response_format: 'json' },
        { name: mp3 ? 'audio.mp3' : 'audio.wav', mime: mp3 ? 'audio/mpeg' : 'audio/wav', source: byteSource(upload) }, boundary, signal),
    }, signal)
    if (typeof payload.text !== 'string') throw new ProviderError('protocol')
    if (payload.text.trim()) transcripts.push(payload.text.trim())
  }
  return transcripts.join('\n')
}

/** OpenAI-compatible ASR；仅组装转写请求，不复用聊天生成参数或 tools。 */
export async function transcribeOpenAiAsr(
  media: readonly AsrMedia[], config: ProviderConfig, dependencies: CompatibleAsrDependencies,
  signal: AbortSignal, options: { readonly raiseErrors?: boolean } = {},
): Promise<string> {
  throwIfCancelled(signal)
  if (!config.model.trim()) throw new ProviderError('input_rejected')
  if (config.api_format?.trim().toLowerCase() && config.api_format.trim().toLowerCase() !== 'openai')
    throw new ProviderError('unsupported')
  if (config.provider === 'openai' && isOpenAiFileAsr(config.model, config.base_url)) {
    try { return await transcribeOpenAiFiles(media, config, dependencies, signal) }
    catch (error) {
      throwIfCancelled(signal)
      if (options.raiseErrors) throw error
      observe(() => dependencies.diagnose?.('openai_file_asr_failed', error))
      return ''
    }
  }
  const parts = await prepareCompatibleAudioParts(media, dependencies, signal, cause => {
    observe(() => dependencies.diagnose?.('compatible_asr_conversion_failed', cause))
    if (options.raiseErrors) throw classifyProviderError(cause)
  })
  if (!parts.length) return ''

  const compatible = { ...config, api_format: 'openai' }
  const policy = adapterFor(compatible)
  const key = normalizedApiKey(config.api_key || (policy.name === 'ollama' ? 'ollama' : 'dummy'))
  const url = endpoint(policy.baseUrl(compatible), 'chat/completions')
  const body = { model: config.model, messages: [{ role: 'user', content: parts }], asr_options: { enable_itn: false } }
  const headers = { ...policy.headers(compatible), Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }
  const provider = config.provider?.trim().toLowerCase()
  return requestCompatibleAsr(dependencies, signal, options, () => requestJson(dependencies, {
    url, method: 'POST', headers, body, timeoutMs: config.timeout_ms,
    allowLocal: provider === 'local' || provider === 'ollama',
  }, signal), payload => {
    const choices = Array.isArray(payload.choices) ? payload.choices : []
    const message = record(record(choices[0]).message)
    if (!choices.length || !Object.keys(message).length) throw new ProviderError('protocol')
    if (message.content == null) return ''
    if (typeof message.content !== 'string') throw new ProviderError('protocol')
    return strip(message.content)
  })
}
