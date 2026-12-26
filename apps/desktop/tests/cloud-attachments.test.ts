import { once } from 'node:events'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { completeStandaloneText } from '@gugu/model-gateway/providers'
import type { ContextReferenceCodec } from '#core-source/agent/ports.js'
import type { MessageEntry } from '#core-source/agent/models.js'
import { createDesktopRunModelTransport } from '#core-source/runtime/desktop-model-transport.js'
import { cloudAttachmentReferences, createCloudAttachmentCodec } from '../src/main/agent/cloud/attachments.js'

it.each([
  { provider: 'openai', model: 'gpt-audio', api_format: 'openai', kind: 'audio', ext: 'wav', suffix: 'chat/completions', wireType: 'input_audio' },
  { provider: 'minimax', model: 'MiniMax-M3.1-Flash', api_format: 'anthropic', kind: 'video', ext: 'mp4', suffix: 'messages', wireType: 'video', host: '127.1' },
  { provider: 'minimax', model: 'MiniMax-M3.1-Flash', api_format: 'anthropic', kind: 'video', ext: 'mp4', suffix: 'messages', wireType: 'video', large: true },
])('将 $kind 附件作为模型输入发送到云推理接口', async fixture => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-cloud-media-'))
  const attachmentId = 'a'.repeat(32)
  const bytes = fixture.large ? Buffer.alloc(5 * 1024 * 1024, 42) : Buffer.from('synthetic media bytes')
  const preset = '10000000-0000-4000-8000-000000000001'
  const modelId = 'cloud_' + 'f'.repeat(20) + '_' + preset
  const fileId = '20000000-0000-4000-8000-000000000001'
  let uploaded = 0, uploads = 0
  const identity = { ownerId: 'owner', sessionId: '1', runId: 'run' }
  const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  let observed: unknown
  let target: string | undefined
  let auth: string | undefined
  const server = createServer(async (request, response) => {
    if (request.url?.endsWith('/media/video/' + preset)) {
      uploads++
      expect(request.headers.authorization).toBe('Bearer synthetic-session')
      expect(request.headers['x-gugu-video-bytes']).toBe(String(bytes.length))
      for await (const chunk of request) uploaded += chunk.length
      response.setHeader('Content-Type', 'application/json')
      response.end(JSON.stringify({ file_id: fileId }))
      return
    }
    target = request.url
    auth = request.headers.authorization
    const buffers: Buffer[] = []
    for await (const chunk of request) buffers.push(chunk)
    observed = JSON.parse(Buffer.concat(buffers).toString())
    response.setHeader('Content-Type', 'application/json')
    response.end(JSON.stringify(fixture.api_format === 'anthropic'
      ? { content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn' }
      : { choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] }))
  })
  server.listen(0, '127.0.0.1')
  try {
    await once(server, 'listening')
    await writeFile(join(directory, attachmentId), bytes)
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('测试服务未启动')
    const path = '/api/v1/desktop/inference/v1'
    const config = { provider: fixture.provider, api_format: fixture.api_format, model: fixture.model,
      audio: true, video: true, base_url: 'http://' + (fixture.host ?? '127.0.0.1') + ':' + address.port + path }
    const factory = createDesktopRunModelTransport(config, modelId, undefined, async (id, url) => {
      expect(id).toBe(modelId)
      expect([config.base_url + '/' + fixture.suffix, config.base_url + '/media/video/' + preset]).toContain(url)
      return 'synthetic-session'
    })
    const base: ContextReferenceCodec = { dehydrate: ({ message }) => message, hydrate: ({ message }) => message }
    const references = cloudAttachmentReferences([{
      attach_id: attachmentId, name: 'example', ext: fixture.ext, kind: fixture.kind, mime: null, size: bytes.length,
    }])
    expect(references).toEqual([{ type: 'attachment_ref', kind: 'cloud-' + fixture.kind, attach_id: attachmentId }])
    const entry: MessageEntry = {
      entryId: 'entry', sequence: 1, revision: 1, source: 'user', persistencePolicy: 'already_persisted',
      message: { role: 'user', content: references },
    }
    const codec = createCloudAttachmentCodec(base, config, factory, { probeVideo: async source => {
      if (fixture.large) {
        expect(source.bytes).toBeUndefined()
        let size = 0
        for await (const chunk of source.stream!()) size += chunk.byteLength
        expect(size).toBe(bytes.length)
      }
      return { duration: 1 }
    } },
      async (owner, id) => owner.ownerId === identity.ownerId && id === attachmentId ? {
        root: directory, relativePath: attachmentId, size_bytes: bytes.length, kind: fixture.kind, extension: fixture.ext,
      } : null, digest, preset)
    const denied = await codec.hydrate(entry, { ...identity, ownerId: 'other' })
    expect(JSON.stringify(denied)).not.toContain(bytes.toString('base64'))
    const message = await codec.hydrate(entry, identity)
    expect(await codec.dehydrate({ ...entry, message }, identity)).toEqual(entry.message)
    expect(JSON.stringify(entry)).not.toContain(bytes.toString('base64'))
    const transport = factory.snapshot(config).create()
    try {
      expect(await completeStandaloneText({
        config, history: [message], prompt: 'Describe media', maxTokens: 32,
        signal: AbortSignal.timeout(5000), identity,
      }, { transport, digest })).toBe('OK')
    } finally { await transport.close() }
    expect(target).toBe(path + '/' + fixture.suffix)
    expect(auth).toBe('Bearer synthetic-session')
    expect(observed).toMatchObject({ model: preset, messages: expect.arrayContaining([
      expect.objectContaining({ role: 'user', content: expect.arrayContaining([expect.objectContaining({ type: fixture.wireType })]) }),
    ]) })
    if (fixture.large) {
      expect(uploaded).toBe(bytes.length)
      expect(JSON.stringify(observed)).toContain('mm_file://' + fileId)
      expect(JSON.stringify(observed).length).toBeLessThan(4096)
      expect(await codec.hydrate(entry, identity)).toEqual(message)
      expect(uploads).toBe(1)
    } else expect(JSON.stringify(observed)).toContain(bytes.toString('base64'))
  } finally {
    server.close()
    await rm(directory, { recursive: true, force: true })
  }
})
