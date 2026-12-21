import { Readable } from 'node:stream'
import type { createDiskFileSearchSources } from './files.js'
import { parseGlobalSearchQuery, type GlobalSearchOperations } from '@gugu/search'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'

export interface GlobalSearchRouteOptions {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
  streamFiles?: ReturnType<typeof createDiskFileSearchSources>['stream']
  operations: GlobalSearchOperations
}

export function registerGlobalSearchRoute(app: FastifyInstance, options: GlobalSearchRouteOptions): void {
  app.get('/api/v1/search/files', { preHandler: options.requireUser }, async (request, reply) => {
    const query = parseGlobalSearchQuery(request.query)
    const owner = options.ownerIdFromRequest(request)
    const controller = new AbortController()
    reply.raw.once('close', () => controller.abort())
    const batches = options.streamFiles?.(owner, query, request.headers['x-search-references'] === '1', controller.signal)
    async function* lines() {
      try {
        if (!batches) {
          yield JSON.stringify({ items: [], scanned: 0, partial: false, done: true }) + '\n'
          return
        }
        for await (const batch of batches) yield JSON.stringify(batch) + '\n'
      } catch {
        // 已开始响应时只能交付脱敏的部分结果标记，不能把底层路径错误写入响应。
        if (!controller.signal.aborted) yield JSON.stringify({ items: [], partial: true, done: true }) + '\n'
      } finally { controller.abort() }
    }
    return reply.type('application/x-ndjson').header('Cache-Control', 'no-store').header('X-Accel-Buffering', 'no')
      .send(Readable.from(lines(), { highWaterMark: 1 }))
  })
  app.get('/api/v1/search', { preHandler: options.requireUser }, async (request, reply) => {
    const controller = new AbortController()
    const onClose = () => { if (!reply.raw.writableEnded) controller.abort() }
    reply.raw.once('close', onClose)
    try {
      const query = parseGlobalSearchQuery(request.query)
      const requested = query.types ?? options.operations.availableTypes
      const types = options.streamFiles && (request.query as Record<string, unknown>).business === '1'
        ? requested.filter(type => type !== 'file' && type !== 'folder') : requested
      return await options.operations.search(options.ownerIdFromRequest(request), { ...query, types }, { signal: controller.signal })
    } finally {
      reply.raw.off('close', onClose)
    }
  })
}
