import type { FastifyInstance } from 'fastify'
import type { ClientOptions, UserFromRequest } from '../../app.js'
import { validateDto } from '../../http/dto.js'
import { clientCreateBodySchema } from '../../http/dtos.js'

export function registerClientRoutes(
  app: FastifyInstance,
  userFromRequest: UserFromRequest,
  clients: ClientOptions,
): void {
  app.get('/api/v1/clients', async (request) => clients.list(userFromRequest(request).id))

  app.post('/api/v1/clients', async (request, reply) => {
    const user = userFromRequest(request)
    const result = validateDto(clientCreateBodySchema, request.body)
    if (!result.ok) return reply.code(422).send({ detail: '联系人请求字段无效' })
    return reply.code(201).send(await clients.create(user.id, result.value))
  })

  app.patch<{ Params: { clientId: string } }>('/api/v1/clients/:clientId', async (request, reply) => {
    const id = Number(request.params.clientId)
    if (!/^\d+$/.test(request.params.clientId) || !Number.isSafeInteger(id) || id < 1)
      return reply.code(422).send({ detail: '联系人标识无效' })
    const result = validateDto(clientCreateBodySchema, request.body)
    if (!result.ok) return reply.code(422).send({ detail: '联系人请求字段无效' })
    if (!clients.update) return reply.code(503).send({ detail: '联系人更新暂不可用' })
    return clients.update(userFromRequest(request).id, id, result.value)
  })

  app.get<{ Params: { clientId: string } }>('/api/v1/clients/:clientId/related', async (request, reply) => {
    const id = Number(request.params.clientId)
    if (!/^\d+$/.test(request.params.clientId) || !Number.isSafeInteger(id) || id < 1)
      return reply.code(422).send({ detail: '联系人标识无效' })
    if (!clients.related) return reply.code(503).send({ detail: '联系人相关内容暂不可用' })
    return clients.related(userFromRequest(request).id, id)
  })

  app.delete('/api/v1/clients/:clientId', async (request, reply) => {
    const user = userFromRequest(request)
    const rawId = (request.params as { clientId: string }).clientId
    if (!/^[+-]?\d+$/.test(rawId) || !Number.isSafeInteger(Number(rawId)))
      return reply.code(422).send({ detail: '联系人标识无效' })
    const clientId = Number(rawId)
    if (clientId <= 0) return reply.code(404).send({ detail: '联系人不存在' })
    await clients.delete(user.id, clientId)
    return reply.code(204).send()
  })
}
