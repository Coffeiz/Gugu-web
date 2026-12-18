import { createHash } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { readProjectFileCount } from '../projects/store.js'
import type { Pool } from 'pg'
import { createProjectSyncStore } from '@gugu/sync/projects'
import { projectMutations, projectPullQuery } from '@gugu/sync/protocol'
import { createPostgresKysely } from '@gugu/database/postgres/kysely'
import { createKyselyNotificationOperations } from '@gugu/core/notifications'
import { createContactSyncStore, createWorkspaceSyncStore, workspaceBodyLimit } from '@gugu/sync/workspace'
import { importTaskNotice, parseTaskNotice, taskNoticeBodyLimit } from '@gugu/sync/task-notices'
import { createSyncEvents } from '@gugu/sync/events'
import { registerMemorySyncRoutes } from './memory.js'
import type { createWebHostMemoryReplica } from './memory-replica.js'
import type { createWebHostMemoryCompaction } from './memory-compaction.js'
import { registerProtectedDomain } from '../../http/user.js'
import type { UserAuthOptions } from '../auth/contracts.js'
import { authenticateUser, extractUserToken, sessionExpiration, verifyUserToken } from '../auth/session/token.js'

export type EnterpriseProjectSync = {
  pool: Pool
  storageRoot: string
  preferences?: boolean
  memory?: ReturnType<typeof createWebHostMemoryReplica>
  memoryCompaction?: ReturnType<typeof createWebHostMemoryCompaction>
  useAccountEventsForLive?: boolean
  publish(owner: string, resource?: 'projects' | 'calendar' | 'mind' | 'notifications' | 'clients'): Promise<unknown>
}

export function registerEnterpriseProjectSync(app: FastifyInstance, auth: UserAuthOptions, options: EnterpriseProjectSync) {
  const store = createProjectSyncStore(options.pool, {
    enterprise: true,
    canChangeProjectPath: async (db, owner, projectId) => (await readProjectFileCount(db, options.storageRoot, owner, projectId)) === 0,
  })
  const notifications = createKyselyNotificationOperations(createPostgresKysely(options.pool), 'postgres')
  const contacts = createContactSyncStore(options.pool)
  const workspace = createWorkspaceSyncStore(options.pool, 'gugu_sync')
  const events = createSyncEvents(options.pool, {
    async identity(token: string, phase) {
      const { user } = await authenticateUser({ method: 'GET', authorization: 'Bearer ' + token }, auth.secret, auth.lookupUser, auth.isSessionRevoked)
      if (options.memory) {
        const device = verifyUserToken(token, auth.secret).deviceId
        if (device) await options.memory.store.markOnline(user.id, device, phase === 'connect').catch(() => {})
      }
      return { user }
    },
  }, request => extractUserToken({ method: 'GET', authorization: request.headers.authorization, cookie: request.headers.cookie }), 'gugu_webhost_sync')
  app.addHook('preClose', async () => { events.stop(); options.memoryCompaction?.dispatch.close() })
  registerProtectedDomain(app, auth, (routes, userFromRequest) => {
    const deviceFor = (request: import('fastify').FastifyRequest) => {
      const token = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '')?.[1]
      return token && verifyUserToken(token, auth.secret).deviceId
    }
    if (options.memory) registerMemorySyncRoutes(routes, options.memory, request => {
      const device = deviceFor(request)
      return device ? { owner: userFromRequest(request).id, device } : null
    }, options.memoryCompaction)
    routes.get('/api/v1/sync/contacts/head', request => contacts.head(userFromRequest(request).id))
    routes.get('/api/v1/sync/contacts/pull', async (request, reply) => {
      if (!deviceFor(request)) return reply.code(403).send({ detail: '同步需要桌面设备会话' })
      const result = await contacts.pull(userFromRequest(request).id, request.url)
      return result ?? reply.code(422).send({ detail: '同步游标无效' })
    })
    routes.post('/api/v1/sync/contacts/push', { bodyLimit: workspaceBodyLimit }, async (request, reply) => {
      if (!deviceFor(request)) return reply.code(403).send({ detail: '同步需要桌面设备会话' })
      const owner = userFromRequest(request).id
      const result = await contacts.push(owner, request.body)
      if (!result) return reply.code(422).send({ detail: '联系人同步请求无效' })
      if (!options.useAccountEventsForLive && result.results.some(item =>
        'status' in item && item.status === 'applied' && !('replayed' in item))) {
        await options.publish(owner, 'clients').catch(() => { /* 已提交的联系人可在重连后读取。 */ })
      }
      return result
    })
    routes.get('/api/v1/sync/workspace/head', request => workspace.heads(userFromRequest(request).id))
    routes.get('/api/v1/sync/workspace/pull', async (request, reply) => {
      if (!deviceFor(request)) return reply.code(403).send({ detail: '同步需要桌面设备会话' })
      const result = await workspace.pull(userFromRequest(request).id, request.url)
      return result ?? reply.code(422).send({ detail: '同步游标无效' })
    })
    routes.post('/api/v1/sync/workspace/push', { bodyLimit: workspaceBodyLimit }, async (request, reply) => {
      if (!deviceFor(request)) return reply.code(403).send({ detail: '同步需要桌面设备会话' })
      const owner = userFromRequest(request).id
      const result = await workspace.push(owner, request.body)
      if (!result) return reply.code(422).send({ detail: '工作区同步请求无效' })
      if (result.results.some(item => 'status' in item && item.status === 'applied' && !('replayed' in item))) {
        await options.publish(owner, result.kind === 'calendar' ? 'calendar' : 'mind').catch(() => {})
      }
      return { results: result.results }
    })
    routes.get('/api/v1/notifications/unread-count', async (request, reply) => {
      const user = userFromRequest(request)
      if (!user.createdAt) return reply.code(500).send({ detail: '用户注册时间缺失' })
      return { count: await notifications.countUnread(user.id, user.createdAt, (request.query as { source?: string }).source === 'system') }
    })
    routes.get('/api/v1/notifications/desktop-tasks/read-state', async (request, reply) => {
      if (!deviceFor(request)) return reply.code(403).send({ detail: '需要已绑定设备的桌面会话' })
      const user = userFromRequest(request)
      if (!user.createdAt) return reply.code(500).send({ detail: '用户注册时间缺失' })
      return notifications.taskReadStates(user.id, user.createdAt)
    })
    routes.post('/api/v1/notifications/desktop-tasks', { bodyLimit: taskNoticeBodyLimit }, async (request, reply) => {
      const device = deviceFor(request)
      if (!device) return reply.code(403).send({ detail: '需要已绑定设备的桌面会话' })
      const notice = parseTaskNotice(request.body)
      if (!notice) return reply.code(422).send({ detail: '任务通知同步内容无效' })
      const user = userFromRequest(request)
      if (!user.createdAt) return reply.code(500).send({ detail: '用户注册时间缺失' })
      const id = await importTaskNotice(options.pool, user.id, device, user.createdAt, notice, true)
      if (id) await options.publish(user.id, 'notifications').catch(() => {
        // 通知已经持久化，网页重连后会补读。
      })
      return { ok: true }
    })
    const stream = async (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
      reply.hijack()
      await events.route(request.raw, '/api/v1/sync/events', reply.raw)
    }
    routes.get('/api/v1/sync/events', stream)
    if (options.useAccountEventsForLive) routes.get('/api/v1/live/stream', stream)
    routes.get('/api/v1/sync/projects/pull', async (request, reply) => {
      const query = projectPullQuery(request.url)
      if (!query) return reply.code(422).send({ detail: '游标或分页大小无效' })
      return store.pullProjects(userFromRequest(request).id, query.cursor, query.limit)
    })
    routes.post('/api/v1/sync/projects/push', { bodyLimit: 128 * 1024 }, async (request, reply) => {
      const mutations = projectMutations(request.body)
      if (!mutations) return reply.code(422).send({ detail: '项目同步请求无效' })
      const owner = userFromRequest(request).id
      const result = await store.pushProjects(owner, mutations)
      if (result.results.some(item => item.status === 'applied' && !item.replayed)) {
        await options.publish(owner).catch(() => { /* 已提交记录仍可通过重连读取。 */ })
      }
      return result
    })
  })
  return async (token: string) => {
    await options.pool.query(`WITH expired AS (
      DELETE FROM gugu_sync.revoked_sessions WHERE expires_at <= now()
    ) INSERT INTO gugu_sync.revoked_sessions(digest,expires_at) VALUES($1,$2) ON CONFLICT DO NOTHING`,
    [sessionDigest(token), sessionExpiration(token, auth.secret)])
    events.revoke(token)
  }
}

function sessionDigest(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function enterpriseSessionIsRevoked(pool: Pool) {
  return async (token: string) => Boolean((await pool.query(
    'SELECT 1 FROM gugu_sync.revoked_sessions WHERE digest=$1 AND expires_at>now()', [sessionDigest(token)],
  )).rowCount)
}
