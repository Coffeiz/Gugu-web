import { readFileSync } from 'node:fs'
import type { FastifyInstance, preHandlerHookHandler } from 'fastify'
import { discoverRelease, scheduleChecks, webPlatform, type ReleaseInfo } from '@gugu/updater'

export function registerReleaseDiscovery(app: FastifyInstance, requireAdmin: preHandlerHookHandler,
  origin = process.env.GUGU_RELEASE_API_ORIGIN?.trim(), request = fetch, arch: string = process.arch) {
  const current: string = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version
  let candidate: ReleaseInfo | null = null
  let state = 'pending'
  const platform = webPlatform(arch)
  const schedule = origin && platform ? scheduleChecks(async () => {
    try {
      candidate = await discoverRelease(origin, platform, current, request)
      state = candidate ? 'available' : 'current'
    } catch (error) {
      state = 'failed'
      throw error
    }
  }) : null
  app.addHook('onClose', async () => { schedule?.stop() })
  // 只读取发布信息。查询结果不能成为宿主机差分任务的授权凭据。
  app.get('/api/v1/admin/update/release', { preHandler: requireAdmin }, async req => {
    if (!schedule) return { current, state: 'disabled' }
    if (state === 'pending' || (req.query as { refresh?: string }).refresh === '1')
      await schedule.run().catch(() => { state = 'failed' })
    return { current, platform, state, candidate: state === 'available' ? candidate : null }
  })
}
