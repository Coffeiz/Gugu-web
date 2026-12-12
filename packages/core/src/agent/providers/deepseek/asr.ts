import type { ProviderConfig } from '../contracts.js'
import { ProviderError, throwIfCancelled } from '../errors.js'
import { requestJson } from '../http.js'
import { byteSource, multipartBody, VendorMediaError } from '../media.js'
import { observe } from '../values.js'
import { decodeAsrBase64, type AsrMedia, type CompatibleAsrDependencies } from '../asr/shared.js'

export const DEEPSEEK_ASR_MODEL = 'deepseek-asr'
export const DEEPSEEK_ASR_MAX_FILE_BYTES = 8 * 1024 * 1024
export const DEEPSEEK_ASR_MAX_DURATION_SECONDS = 120
const endpoint = 'https://api.deepseek.com/v1/tools/asr'

export function deepseekAsrEndpoint(baseUrl?: string): string {
  const value = baseUrl?.trim().replace(/\/+$/, '')
  if (value && !['https://api.deepseek.com', 'https://api.deepseek.com/v1', endpoint].includes(value))
    throw new ProviderError('input_rejected')
  return endpoint
}

/** 读取 PCM WAV 的真实帧长度，忽略客户端提供的 duration。 */
export function pcmWavDuration(raw: Uint8Array): number | null {
  if (raw.length < 44) return null
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  const tag = (offset: number) => view.getUint32(offset)
  if (tag(0) !== 0x52494646 || tag(8) !== 0x57415645 || view.getUint32(4, true) + 8 !== raw.length) return null
  let bytesPerSecond = 0, frameSize = 0, dataLength = 0
  for (let offset = 12; offset + 8 <= raw.length;) {
    const kind = tag(offset), size = view.getUint32(offset + 4, true), start = offset + 8
    if (start + size > raw.length) return null
    if (kind === 0x666d7420 && size >= 16) {
      const channels = view.getUint16(start + 2, true), rate = view.getUint32(start + 4, true)
      if (view.getUint16(start, true) !== 1 || ![1, 2].includes(channels)
        || ![8000, 16000, 22050, 24000, 32000, 44100, 48000].includes(rate)
        || view.getUint16(start + 14, true) !== 16) return null
      frameSize = channels * 2
      bytesPerSecond = rate * frameSize
      if (view.getUint16(start + 12, true) !== frameSize || view.getUint32(start + 8, true) !== bytesPerSecond) return null
    } else if (kind === 0x64617461) dataLength += size
    offset = start + size + (size % 2)
  }
  return bytesPerSecond && dataLength && dataLength % frameSize === 0 ? dataLength / bytesPerSecond : null
}

export async function transcribeDeepSeekAsr(
  media: readonly AsrMedia[], config: ProviderConfig, dependencies: CompatibleAsrDependencies,
  signal: AbortSignal, options: { readonly raiseErrors?: boolean } = {},
): Promise<string> {
  throwIfCancelled(signal)
  const url = deepseekAsrEndpoint(config.base_url)
  const key = config.api_key?.trim()
  if (!key || !/^[\x21-\x7e]+$/.test(key)) throw new ProviderError('authentication')
  if (config.model.trim() !== DEEPSEEK_ASR_MODEL) throw new ProviderError('unsupported')
  const transcripts: string[] = []
  try {
    for (const item of media) {
      throwIfCancelled(signal)
      if (item.type !== 'audio' || !item.raw && !item.b64) continue
      let raw = item.raw ?? decodeAsrBase64(item.b64!)
      if (raw.byteLength > DEEPSEEK_ASR_MAX_FILE_BYTES) throw new VendorMediaError('deepseek_asr_size_limit')
      let duration = pcmWavDuration(raw)
      if (duration === null) {
        const wav = await dependencies.toWav(raw, signal)
        throwIfCancelled(signal)
        if (!wav) throw new VendorMediaError('asr_conversion')
        raw = wav
        duration = pcmWavDuration(raw)
      }
      if (raw.byteLength > DEEPSEEK_ASR_MAX_FILE_BYTES) throw new VendorMediaError('deepseek_asr_size_limit')
      if (duration === null) throw new VendorMediaError('asr_duration_unknown')
      if (duration > DEEPSEEK_ASR_MAX_DURATION_SECONDS) throw new VendorMediaError('deepseek_asr_duration_limit')
      const boundary = `gugu_asr_${crypto.randomUUID().replace(/-/g, '')}`
      const payload = await requestJson(dependencies, {
        url, method: 'POST', timeoutMs: config.timeout_ms,
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: multipartBody({}, { name: 'audio.wav', mime: 'audio/wav', source: byteSource(raw) }, boundary, signal),
      }, signal)
      if (typeof payload.text !== 'string') throw new ProviderError('protocol')
      if (payload.text.trim()) transcripts.push(payload.text.trim())
    }
    return transcripts.join('\n')
  } catch (error) {
    throwIfCancelled(signal)
    observe(() => dependencies.diagnose?.('deepseek_asr_failed', error))
    if (options.raiseErrors) throw error
    return ''
  }
}
