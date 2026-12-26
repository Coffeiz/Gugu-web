import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { DesktopAuxiliaryModelDraft } from '@gugu/core/byok/contracts'
import { auxiliaryModelHandlers, createDesktopEmbeddingResolver, createDesktopImageGenerationResolver, createDesktopImVoiceTranscriber } from '../src/main/modules/agent/auxiliary-model.js'
import { desktopAgentAttachmentHandlers } from '../src/main/modules/agent/attachments.js'
import { createDesktopCloudVoice } from '../src/main/modules/agent/cloud/voice.js'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createDesktopRecordingTranscriber } from '../src/main/modules/agent/voice-recording.js'

it('本机语音和 Embedding 独立启用、加密保存，并用各自的协议测试连接', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-auxiliary-'))
  const plaintext = new Map<string, string>()
  const encryption = {
    async isAsyncEncryptionAvailable() { return true },
    async encryptStringAsync(value: string) {
      const encrypted = randomBytes(32)
      plaintext.set(encrypted.toString('hex'), value)
      return encrypted
    },
    async decryptStringAsync(value: Buffer) {
      return { result: plaintext.get(value.toString('hex'))!, shouldReEncrypt: false }
    },
  }
  const calls: Array<{ path?: string; key?: string; body: unknown }> = []
  const provider = createServer(async (request, response) => {
    const body = await Array.fromAsync(request)
    calls.push({
      path: request.url, key: request.headers.authorization,
      body: body.length ? JSON.parse(Buffer.concat(body).toString()) : undefined,
    })
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(request.url === '/v1/embeddings' ? { data: [{ embedding: [0, 1, 2] }] }
      : request.url === '/v1/models' ? { data: [{ id: 'engine-a' }] } : { choices: [{ message: { content: '成功' } }] }))
  })

  try {
    await new Promise<void>(resolve => provider.listen(0, '127.0.0.1', resolve))
    const base_url = `http://127.0.0.1:${(provider.address() as AddressInfo).port}/v1`
    const resolvedModels: Array<string | undefined> = []
    const resolveEmbedding = createDesktopEmbeddingResolver(directory, encryption)
    const connect = () => auxiliaryModelHandlers(directory, encryption, undefined, async () => {
      resolvedModels.push((await resolveEmbedding())?.model)
    })[DESKTOP_CHANNELS.auxiliaryModel]!
    const request = connect()
    const speech: DesktopAuxiliaryModelDraft = {
      capability: 'speech_to_text', provider: 'local', base_url, model: 'speech-a', api_format: 'openai', value: 'synthetic-speech-key',
    }
    const embedding: DesktopAuxiliaryModelDraft = { ...speech, capability: 'embedding', model: 'embed-a', dimensions: 3, value: '' }
    await request({ action: 'create', input: speech })
    const diagnose = vi.fn()
    const transcriber = createDesktopImVoiceTranscriber(directory, encryption, {
      async toWav() { return null }, async probeAudioDuration() { return null },
    }, undefined, diagnose)
    const audio = { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/wav', ext: 'wav' }
    await expect(transcriber.transcribe(audio, AbortSignal.timeout(5_000), async () => true)).resolves.toBe('成功')
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/chat/completions', key: 'Bearer synthetic-speech-key',
      body: { model: 'speech-a', messages: [{ role: 'user', content: [{ type: 'input_audio' }] }] },
    })
    const callCount = calls.length
    await expect(transcriber.transcribe(audio, AbortSignal.timeout(5_000), async () => false))
      .rejects.toMatchObject({ name: 'ImVoiceRuntimeError', code: 'unauthorized' })
    expect(calls).toHaveLength(callCount)
    expect(diagnose).not.toHaveBeenCalled()
    expect(resolvedModels).toEqual([])
    await request({ action: 'create', input: embedding })
    await request({ action: 'create', input: { ...embedding, provider: 'ollama', api_format: 'native', model: 'embed-b' } })

    const list = await connect()({ action: 'list' })
    expect(list).toMatchObject({ items: [
      { id: 1, model: 'speech-a', enabled: true, has_value: true },
      { id: 2, model: 'embed-a', enabled: false, dimensions: 3 },
      { id: 3, model: 'embed-b', enabled: true, dimensions: 3 },
    ] })
    expect(JSON.stringify(list)).not.toContain(speech.value)
    expect((await readFile(join(directory, 'auxiliary-models'))).includes(Buffer.from(speech.value))).toBe(false)

    await expect(request({ action: 'test', id: 1 })).resolves.toMatchObject({ ok: true })
    await expect(request({ action: 'test', id: 2 })).resolves.toMatchObject({ ok: true })
    await expect(request({ action: 'test', id: 3 })).resolves.toMatchObject({ ok: true })
    await expect(request({ action: 'models', input: { provider: 'local', base_url, api_format: 'openai', api_key: '', credential_id: 1 } }))
      .resolves.toEqual({ models: ['engine-a'] })
    expect(calls).toMatchObject([
      { path: '/v1/chat/completions', key: 'Bearer synthetic-speech-key', body: { model: 'speech-a' } },
      { path: '/v1/chat/completions', key: 'Bearer synthetic-speech-key' },
      { path: '/v1/embeddings', body: { input: 'ping', model: 'embed-a', dimensions: 3 } },
      { path: '/v1/embeddings', body: { input: 'ping', model: 'embed-b', dimensions: 3 } },
      { path: '/v1/models', key: 'Bearer synthetic-speech-key' },
    ])
    await expect(request({ action: 'update', id: 1, input: { base_url: 'https://example.test/v1' } }))
      .rejects.toMatchObject({ code: 'invalid_request' })
    await expect(request({ action: 'preview', input: { ...embedding, capability: 'speech_to_text', credential_id: 2 } }))
      .rejects.toMatchObject({ code: 'invalid_request' })
    expect(calls).toHaveLength(5)
    await request({ action: 'update', id: 2, input: { enabled: true, value: 'synthetic-embedding-key' } })
    await expect(request({ action: 'update', id: 2, input: { value: '' } })).resolves.toMatchObject({ has_value: false })
    expect(await request({ action: 'list' })).toMatchObject({ items: [{ enabled: true }, { enabled: true }, { enabled: false }] })
    await request({ action: 'delete', id: 2 })
    expect(await connect()({ action: 'list' })).toMatchObject({ items: [{ id: 1 }, { id: 3 }] })
    expect(resolvedModels).toEqual(['embed-a', 'embed-b', 'embed-a', 'embed-a', undefined])
    const stage = vi.fn(async <T>(_method: string, params: { attachment: unknown }) => params.attachment as T)
    const upload = desktopAgentAttachmentHandlers({ request: stage }, directory,
      createDesktopRecordingTranscriber(directory, encryption, undefined))[DESKTOP_CHANNELS.agentAttachment]!
    const wav = Buffer.from('524946462800000057415645666d74201000000001000100803e0000007d000002001000646174610400000000000000', 'hex')
    const recording = { action: 'upload', name: '录音.wav', mime: 'audio/wav', voice: true }
    await expect(upload({ ...recording, data: new Uint8Array([1, 2, 3]) })).rejects.toMatchObject({ code: 'invalid_request' })
    expect(calls).toHaveLength(5)
    await expect(upload({ ...recording, data: wav })).resolves.toMatchObject({ transcript: '成功', duration: 2 / 16_000 })
    expect(stage).toHaveBeenCalledWith('agent.attachments.stage', {
      attachment: expect.objectContaining({ transcript: '成功', voice: true }),
    })
    expect(calls.at(-1)).toMatchObject({
      path: '/v1/chat/completions', key: 'Bearer synthetic-speech-key',
      body: { model: 'speech-a', messages: [{ role: 'user', content: [{
        type: 'input_audio', input_audio: { data: `data:audio/wav;base64,${wav.toString('base64')}` },
      }] }] },
    })

    let session: RemoteSession | null = {
      provider: 'managed', origin: 'https://example.test', token: 'a'.repeat(43),
      accountId: 'aca18554-5cf2-4226-a63a-d7c6c840af34',
    }
    let available = false
    const cloudRequest = vi.fn<typeof fetch>(async (url, init) => {
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + 'a'.repeat(43))
      if (String(url).endsWith('/transcribe')) {
        expect(JSON.parse(String(init?.body))).toEqual({ audio: wav.toString('base64') })
        return Response.json({ text: '云端转写' })
      }
      return Response.json({ available })
    })
    const cloud = createDesktopCloudVoice({ read: async () => session }, cloudRequest)
    const cloudHandlers = auxiliaryModelHandlers(directory, encryption, undefined, undefined, cloud)
    const cloudConfig = cloudHandlers[DESKTOP_CHANNELS.auxiliaryModel]!
    expect(await cloudConfig({ action: 'list' })).not.toHaveProperty('cloudVoice')
    available = true
    expect(await cloudConfig({ action: 'list' })).toMatchObject({ cloudVoice: { selected: false } })
    await cloudConfig({ action: 'selectCloudVoice' })
    const record = createDesktopRecordingTranscriber(directory, encryption, undefined, cloud)
    await expect(record(wav)).resolves.toMatchObject({ transcript: '云端转写' })
    available = false
    expect(await cloudConfig({ action: 'list' })).toMatchObject({ voiceAvailable: false })
    session = null
    expect(await cloudConfig({ action: 'list' })).not.toHaveProperty('cloudVoice')
    await expect(record(wav)).resolves.toMatchObject({ transcript: '成功' })

  } finally {
    provider.closeAllConnections()
    await new Promise<void>(resolve => provider.close(() => resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})


it('生图凭据仅支持标准 H3，默认独立启用且切换或停用后旧绑定失效', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-image-model-'))
  try {
    const plaintext = new Map<string, string>()
    const encryption = {
      async isAsyncEncryptionAvailable() { return true },
      async encryptStringAsync(value: string) {
        const encrypted = randomBytes(32)
        plaintext.set(encrypted.toString('hex'), value)
        return encrypted
      },
      async decryptStringAsync(value: Buffer) { return { result: plaintext.get(value.toString('hex'))!, shouldReEncrypt: false } },
    }
    const request = auxiliaryModelHandlers(directory, encryption)[DESKTOP_CHANNELS.auxiliaryModel]!
    const bind = createDesktopImageGenerationResolver(directory, encryption)
    const draft: DesktopAuxiliaryModelDraft = { capability: 'image_generation', provider: 'minimax', api_format: 'minimax-image',
      model: 'MiniMax-H3-Image', base_url: 'https://api.minimax.cn', value: 'synthetic-key' }
    await expect(bind()).resolves.toBeNull()
    await expect(request({ action: 'create', input: { ...draft, model: 'MiniMax-H3-Image-Highspeed' } })).rejects.toMatchObject({ code: 'invalid_request' })
    await expect(request({ action: 'create', input: draft })).resolves.toMatchObject({ id: 1, enabled: true })
    const first = await bind()
    expect(first?.apiKey).toBe(draft.value)
    expect(JSON.stringify(await request({ action: 'list' }))).not.toContain(draft.value)
    await expect(request({ action: 'update', id: 1, input: { base_url: 'https://invalid.example.test' } })).rejects.toMatchObject({ code: 'invalid_request' })
    await expect(request({ action: 'update', id: 1, input: { base_url: 'https://api.minimax.io' } })).rejects.toMatchObject({ code: 'invalid_request' })
    await request({ action: 'update', id: 1, input: { base_url: 'https://api.minimax.io/v1', value: 'rotated-synthetic-key' } })
    expect((await bind())?.baseUrl).toBe('https://api.minimax.io')
    expect((await bind())?.version).not.toBe(first?.version)
    const ark = { provider: 'volcengine', api_format: 'ark-image',
      model: 'doubao-seedream-5-5-261028', base_url: 'https://ark.cn-beijing.volces.com/api/v3' }
    await expect(request({ action: 'update', id: 1, input: ark })).rejects.toMatchObject({ code: 'invalid_request' })
    await request({ action: 'update', id: 1, input: { ...ark, value: 'synthetic-ark-key' } })
    await expect(bind()).resolves.toMatchObject({ provider: ark.provider, model: ark.model, baseUrl: 'https://ark.cn-beijing.volces.com' })
    await request({ action: 'update', id: 1, input: { model: 'doubao-seedream-5-0-pro-260628' } })
    await expect(bind()).resolves.toMatchObject({ model: 'doubao-seedream-5-0-pro-260628', apiKey: 'synthetic-ark-key' })
    await expect(request({ action: 'update', id: 1, input: { model: 'doubao-seedream-4-5-251128' } })).rejects.toMatchObject({ code: 'invalid_request' })
    await request({ action: 'update', id: 1, input: { model: 'ep-synthetic-123' } })
    await expect(bind()).resolves.toMatchObject({ model: 'ep-synthetic-123', apiKey: 'synthetic-ark-key' })
    const cloud = auxiliaryModelHandlers(directory, encryption, undefined, undefined, undefined,
      { configuration: async () => ({ managed: true, version: 'v1', priceCny: '0.02' }) })[DESKTOP_CHANNELS.auxiliaryModel]!
    await expect(cloud({ action: 'list' })).resolves.toMatchObject({ cloudImage: { selected: false } })
    await expect(request({ action: 'selectCloudImage' })).rejects.toMatchObject({ code: 'model_unavailable' })
    expect(await bind()).not.toBeNull()
    await cloud({ action: 'selectCloudImage' })
    await expect(bind()).resolves.toBeNull()
    await expect(cloud({ action: 'list' })).resolves.toMatchObject({ cloudImage: { selected: true } })
    await cloud({ action: 'update', id: 1, input: { enabled: true } })
    await expect(bind()).resolves.toMatchObject({ apiKey: 'synthetic-ark-key' })
    await request({ action: 'update', id: 1, input: { enabled: false } })
    await expect(bind()).resolves.toBeNull()
  } finally { await rm(directory, { recursive: true, force: true }) }
})
