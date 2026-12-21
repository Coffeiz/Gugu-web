import { modelNetwork, modelTransport } from '@gugu/model-gateway'
import type { FastifyInstance, FastifyReply } from 'fastify'
import { createByokCredentialTestProbe } from '@gugu/core/byok/credential-probe'
import { MissingConfigOverrideError } from '../../adapters/config/config-override-file.js'
import { createImagePresetStore, ImagePresetError } from '../agent/tools/image-presets.js'
import type { AdminConfigOptions } from './config.js'

export function registerAdminImagePresetRoutes(app: FastifyInstance, options: AdminConfigOptions) {
  const store = createImagePresetStore(options.path, options.env)
  const testCredential = createByokCredentialTestProbe(options.env, { createTransport: local => modelTransport(modelNetwork(options.env), local) })
  const guard = { preHandler: options.requireAdmin }
  const route = '/api/v1/admin/agent/image-presets'
  async function send<T>(reply: FastifyReply, work: () => Promise<T> | T) {
    try { return await work() }
    catch (error) {
      if (error instanceof MissingConfigOverrideError)
        return reply.code(409).send({ detail: 'WebHost 运行配置文件不存在，请配置有效的覆盖文件后再保存生图预设。' })
      if (error instanceof ImagePresetError) return reply.code(error.statusCode).send({ detail: error.message })
      return reply.code(500).send({ detail: '生图预设操作失败' })
    }
  }
  app.get(route, guard, (_request, reply) => send(reply, () => store.list()))
  app.post(route, guard, (request, reply) => send(reply, () => store.save(request.body)))
  app.put<{ Params: { id: string } }>(route + '/:id', guard, (request, reply) =>
    send(reply, () => store.save(request.body, request.params.id)))
  app.delete<{ Params: { id: string } }>(route + '/:id', guard, (request, reply) =>
    send(reply, () => store.remove(request.params.id)))
  app.post<{ Params: { id: string } }>(route + '/:id/activate', guard, (request, reply) =>
    send(reply, () => store.activate(request.params.id)))
  app.post(route + '/deactivate', guard, (_request, reply) => send(reply, () => store.activate(null)))
  app.post(route + '/test', guard, (request, reply) => send(reply, async () =>
    testCredential(await store.probeInput(request.body))))
}
