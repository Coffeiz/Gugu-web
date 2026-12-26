import { createHash } from 'node:crypto'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import type { Pool } from 'pg'
import { z } from 'zod'
import { dataContext } from '@gugu/core/contracts'
import type { SqlDataRuntime } from '@gugu/core/data'
import { pcmWavDuration, type ProviderTransport } from '@gugu/model-gateway/providers'
import { MINIMAX_IMAGE_MODEL, prepareRemoteImages } from '@gugu/core/tools/media-generation'
import type { ImVoiceInput } from '@gugu/gateway/media'
import { readImageBinding } from '../agent/tools/image-generation.js'

export interface DesktopMedia {
  pool: Pool
  core: SqlDataRuntime
  path: string
  env: NodeJS.ProcessEnv
  authorize(owner: string): Promise<boolean>
  transcribe(owner: string, input: ImVoiceInput): Promise<string | null>
  transport(signal: AbortSignal): ProviderTransport
}

const generation = z.object({
  version: z.string().regex(/^[a-f0-9]{64}$/), requestId: z.uuid(),
  args: z.record(z.string(), z.unknown()), references: z.array(z.string()).max(16),
}).strict()

export function registerDesktopMedia(app: FastifyInstance, access: {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
}, media: DesktopMedia, voice?: { available(owner: string): Promise<boolean> }) {
  const auth = { preHandler: access.requireUser }
  app.get('/api/v1/desktop/voice', auth, async request => ({
    available: await voice?.available(access.ownerIdFromRequest(request)) ?? false,
  }))
  app.post('/api/v1/desktop/voice/transcribe', { ...auth, bodyLimit: 5_200_000 }, async (request, reply) => {
    const owner = access.ownerIdFromRequest(request)
    const body = z.object({ audio: z.base64() }).strict().safeParse(request.body)
    if (!body.success) return reply.code(422).send({ detail: '录音无效' })
    const bytes = Buffer.from(body.data.audio,'base64')
    const duration = pcmWavDuration(bytes)
    if (!duration || duration > 120) return reply.code(422).send({ detail: '录音无效或过长' })
    const text = await media.transcribe(owner,{ bytes,mime:'audio/wav',ext:'wav' })
    return text == null ? reply.code(503).send({ detail: '语音转写不可用' }) : { text }
  })
  const binding = async (owner: string) => await media.authorize(owner)
    ? readImageBinding(media.pool,owner,media.path,media.env) : null
  app.get('/api/v1/desktop/image', auth, async request => {
    const model = await binding(access.ownerIdFromRequest(request))
    return model ? { available: true, version: model.version, provider: 'provider' in model ? model.provider : 'minimax',
      model: 'model' in model ? model.model : MINIMAX_IMAGE_MODEL } : { available: false }
  })
  app.post('/api/v1/desktop/image/generate',{ ...auth, bodyLimit: 65 * 1024 * 1024 },async (request,reply) => {
    const owner = access.ownerIdFromRequest(request)
    const parsed = generation.safeParse(request.body)
    if (!parsed.success) return reply.code(422).send({ detail: '生图参数无效' })
    const { version,requestId,args,references } = parsed.data
    const model = await binding(owner)
    if (!model || model.version !== version) return reply.code(409).send({ detail: '生图预设已变化' })
    const send = await prepareRemoteImages(model,args,references).catch(() => null)
    if (!send) return reply.code(422).send({ detail: '参考图或生图参数无效' })
    // 先持久化尝试记录。网络中断时拒绝重发，避免重复计费。
    const digest = createHash('sha256').update(JSON.stringify(parsed.data)).digest('hex')
    const attempt = await media.core.operationWithTransaction(dataContext(owner),requestId,'desktop.image.attempt',{ digest }, async () => true)
    if (attempt.replayed || (await binding(owner))?.version !== version) return reply.code(409).send({ detail: '请检查生图请求状态' })
    const signal = AbortSignal.timeout(120_000)
    const transport = media.transport(signal)
    try { return await send(transport,signal) }
    catch { return reply.code(502).send({ detail: '生图请求失败，未自动重试' }) }
    finally { await transport.close?.() }
  })
}
