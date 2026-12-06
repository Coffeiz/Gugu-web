import { describe, expect, it, vi } from 'vitest'
import { transcribeCompatibleAsr } from '../../../src/agent/providers/asr.js'
import { DEEPSEEK_ASR_MAX_FILE_BYTES, deepseekAsrEndpoint } from '../../../src/agent/providers/deepseek/asr.js'
import type { ProviderHttpRequest } from '../../../src/agent/providers/contracts.js'

function pcmWav(seconds = 1) {
  const bytes = Buffer.alloc(44 + seconds * 16_000)
  bytes.write('RIFF', 0)
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write('WAVEfmt ', 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(8_000, 24)
  bytes.writeUInt32LE(16_000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write('data', 36)
  bytes.writeUInt32LE(bytes.length - 44, 40)
  return bytes
}

const config = { provider: 'deepseek', api_format: 'deepseek-asr', model: 'deepseek-asr', api_key: 'test-secret' }
const signal = new AbortController().signal

describe('DeepSeek ASR', () => {
  it('只向官方端点提交 file 字段，并读取完整转写', async () => {
    const audio = pcmWav()
    const request = vi.fn(async (input: ProviderHttpRequest) => {
      expect(input.url).toBe('https://api.deepseek.com/v1/tools/asr')
      expect(input.headers?.Authorization).toBe('Bearer test-secret')
      const chunks: Uint8Array[] = []
      for await (const part of input.body as AsyncIterable<Uint8Array>) chunks.push(part)
      const body = Buffer.concat(chunks)
      expect(body.includes(audio)).toBe(true)
      expect(body.toString()).toMatch(/name="file"; filename="audio.wav"/)
      expect(body.toString()).not.toContain('name="model"')
      return { status: 200, headers: {}, body: (async function* () { yield Buffer.from('{"text":"测试语音","duration_ms":1000}') })(), async cancel() {} }
    })
    const toWav = vi.fn(async () => audio)
    const result = await transcribeCompatibleAsr([{ type: 'audio', raw: Buffer.from('待转码') }], config,
      { transport: { request }, toWav, digest: () => '' }, signal, { raiseErrors: true })
    expect(result).toBe('测试语音')
    expect(toWav).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledOnce()
  })

  it('按实际音频检查时长和大小，并拒绝自定义厂商地址', async () => {
    const request = vi.fn()
    const deps = { transport: { request }, toWav: async () => null, digest: () => '' }
    const send = (raw: Uint8Array) => transcribeCompatibleAsr([{ type: 'audio', raw, duration: 1 }], config, deps, signal, { raiseErrors: true })
    await expect(send(pcmWav(121))).rejects.toMatchObject({ mediaReason: 'deepseek_asr_duration_limit' })
    await expect(send(Buffer.alloc(DEEPSEEK_ASR_MAX_FILE_BYTES + 1))).rejects.toMatchObject({ mediaReason: 'deepseek_asr_size_limit' })
    expect(() => deepseekAsrEndpoint('https://example.test/v1/tools/asr')).toThrow()
    expect(request).not.toHaveBeenCalled()
  })
})
