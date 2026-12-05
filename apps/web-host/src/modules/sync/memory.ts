import type { FastifyInstance, FastifyRequest } from 'fastify'
import { maxMemoryValueBytes } from '@gugu/sync/memory/records'
import { maxMemoryTurnBytes } from '@gugu/sync/memory/history'
import type { MemoryCompactionLease } from '@gugu/sync/memory/compaction'
import { isUuid } from '@gugu/sync/protocol'
import type { createWebHostMemoryReplica } from './memory-replica.js'
import type { createWebHostMemoryCompaction } from './memory-compaction.js'

type IdentifyDevice = (request: FastifyRequest) => { owner: string; device: string } | null

export function registerMemorySyncRoutes(routes: FastifyInstance, replica: ReturnType<typeof createWebHostMemoryReplica>,
  identityFor: IdentifyDevice, compaction?: ReturnType<typeof createWebHostMemoryCompaction>) {
  const prefix = '/api/v1/sync/memory'
  const { store } = replica
  async function authorized(request: FastifyRequest) {
    const identity = identityFor(request)
    return identity && await store.enabled(identity.owner, identity.device) ? identity : null
  }
  routes.get(prefix + '/settings', async (request, reply) => {
    const identity = identityFor(request)
    if (!identity) return reply.code(403).send({ detail: '记忆同步需要已绑定设备的桌面会话' })
    return { enabled: await store.enabled(identity.owner, identity.device) }
  })
  routes.patch(prefix + '/settings', async (request, reply) => {
    const identity = identityFor(request)
    if (!identity) return reply.code(403).send({ detail: '记忆同步需要已绑定设备的桌面会话' })
    const body = request.body as { enabled?: unknown } | null
    if (typeof body?.enabled !== 'boolean') return reply.code(422).send({ detail: '记忆同步设置无效' })
    const enabled = await store.setEnabled(identity.owner, identity.device, body.enabled)
    if (enabled) await store.markOnline(identity.owner, identity.device, true)
    return { enabled }
  })
  routes.get(prefix + '/pull', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity)
      return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    await replica.reconcile(identity.owner)
    const { cursor = '0' } = request.query as { cursor?: unknown }
    const result = typeof cursor === 'string' ? await store.pull(identity.owner, cursor) : null
    return result ?? reply.code(422).send({ detail: '记忆同步游标无效' })
  })
  routes.post(prefix + '/push', { bodyLimit: maxMemoryValueBytes * 6 + 8192 }, async (request, reply) => {
    const identity = await authorized(request)
    if (!identity)
      return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    await replica.reconcile(identity.owner)
    const result = await store.push(identity.owner, request.body, identity.device)
    if (result?.cursor) await replica.reconcile(identity.owner)
    return result ?? reply.code(422).send({ detail: '记忆同步变更无效' })
  })
  if (!compaction) return
  routes.post(prefix + '/history', { bodyLimit: maxMemoryTurnBytes * 6 + 8192 }, async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    const result = await compaction.history.append(identity.owner, request.body, identity.device)
    if (result) await compaction.synchronize(identity.owner)
    return result ?? reply.code(422).send({ detail: '已提交会话批次无效' })
  })
  routes.get(prefix + '/history', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    const { cursor = '0' } = request.query as { cursor?: unknown }
    if (typeof cursor !== 'string' || !/^\d{1,18}$/u.test(cursor)) return reply.code(422).send({ detail: '会话同步游标无效' })
    await compaction.synchronize(identity.owner)
    return { turns: await compaction.history.pull(identity.owner, cursor) }
  })
  routes.post(prefix + '/compaction/request', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    const body = request.body as { streamId?: unknown; throughTurnId?: unknown } | null
    if (!isUuid(body?.streamId) || !isUuid(body?.throughTurnId)) return reply.code(422).send({ detail: '记忆压缩范围无效' })
    return { queued: await compaction.request(identity.owner, body.streamId, body.throughTurnId) }
  })
  routes.post(prefix + '/compaction/claim', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    return { lease: await compaction.dispatch.claim(identity.owner, identity.device) }
  })
  routes.post(prefix + '/compaction/finish', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    const body = request.body as { lease?: Omit<MemoryCompactionLease, 'worker'>; delta?: unknown } | null
    const lease = body?.lease
    if (!lease || !isUuid(lease.id) || !isUuid(lease.token) || !isUuid(lease.streamId)
      || !Number.isSafeInteger(lease.previous) || !Number.isSafeInteger(lease.through)
      || typeof lease.sourceDigest !== 'string' || !/^[a-f0-9]{64}$/u.test(lease.sourceDigest))
      return reply.code(422).send({ detail: '记忆压缩回执无效' })
    const result = await compaction.dispatch.finish(identity.owner, identity.device, lease, body?.delta)
    return result.status === 'invalid' ? reply.code(422).send({ detail: '记忆压缩结果无效' }) : result
  })
  routes.get(prefix + '/compaction/pull', async (request, reply) => {
    const identity = await authorized(request)
    if (!identity) return reply.code(403).send({ detail: '当前设备未授权记忆同步' })
    const { cursor = '0' } = request.query as { cursor?: unknown }
    if (typeof cursor !== 'string' || !/^\d{1,18}$/u.test(cursor)) return reply.code(422).send({ detail: '记忆压缩游标无效' })
    return { changes: await compaction.store.pull(identity.owner, cursor) }
  })
}
