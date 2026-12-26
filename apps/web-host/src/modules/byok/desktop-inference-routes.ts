import { modelChoice } from './model-catalog.js'
import { Readable } from 'node:stream'
import type { FastifyInstance, preHandlerHookHandler, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { desktopByokEndpoints, desktopByokInferenceRoot, desktopByokModelPath, desktopByokRefHeader, desktopAccountModelRefPattern } from '@gugu/model-gateway/desktop-inference'
import type { JsonObject } from '@gugu/model-gateway/providers'
import type { DesktopByokInference } from './desktop-inference.js'

const refSchema = z.string().regex(desktopAccountModelRefPattern)
const selectionSchema = z.object({ ref: refSchema.optional(), credential_id: modelChoice.optional() }).strict()
  .refine(value => value.ref === undefined || value.credential_id === undefined)
const payloadSchema = z.record(z.string(), z.unknown())
const responseTypes = new Set(['text/event-stream', 'application/json', 'application/x-ndjson', 'application/ndjson'])
const upstreamStatus = new Set([400, 401, 403, 408, 413, 422, 429, 502, 503, 504])

export function registerDesktopByokInference(app: FastifyInstance, access: {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
}, inference: DesktopByokInference) {
  app.post(desktopByokModelPath, { preHandler: access.requireUser }, async (request, reply) => {
    const input = selectionSchema.safeParse(request.body)
    if (!input.success) return reply.code(422).send({ detail: '模型参数无效' })
    return inference.describe(access.ownerIdFromRequest(request), input.data.ref, input.data.credential_id)
  })

  for (const path of Object.values(desktopByokEndpoints)) {
    app.post(desktopByokInferenceRoot + path, { preHandler: access.requireUser, bodyLimit: 24 * 1024 * 1024 }, async (request, reply) => {
      const ref = refSchema.safeParse(request.headers[desktopByokRefHeader])
      const body = payloadSchema.safeParse(request.body)
      if (!ref.success || !body.success) return reply.code(422).send({ detail: '推理参数无效' })

      const abort = new AbortController()
      const deadline = AbortSignal.timeout(180_000)
      const signal = AbortSignal.any([abort.signal, deadline])
      let remote: Awaited<ReturnType<DesktopByokInference['request']>> | undefined
      let closed = false
      const onClose = () => {
        abort.abort()
        if (remote) void close().catch(() => {})
      }
      reply.raw.once('close', onClose)
      async function close() {
        if (closed) return
        closed = true
        reply.raw.off('close', onClose)
        try { await remote?.response.cancel() }
        finally { await remote?.close() }
      }
      try {
        remote = await inference.request(access.ownerIdFromRequest(request), ref.data, path, body.data as JsonObject, signal)
        signal.throwIfAborted()
        const { response } = remote
        if (response.status !== 200) {
          await close()
          return reply.code(upstreamStatus.has(response.status) ? response.status : 502)
            .send({ error: { message: '模型服务请求失败' } })
        }
        const type = response.headers['content-type']?.split(';')[0]?.trim()
        if (!type || !responseTypes.has(type)) {
          await close()
          return reply.code(502).send({ error: { message: '模型服务返回了不支持的响应格式' } })
        }
        return reply.header('Cache-Control', 'no-store').type(type).send(Readable.from((async function* () {
          try { yield* response.body }
          finally { await close() }
        })(), { objectMode: false }))
      } catch (error) {
        await close()
        throw error
      }
    })
  }
}
