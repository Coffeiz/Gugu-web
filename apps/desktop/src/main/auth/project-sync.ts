import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import type { ProjectSyncStatus, RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../core-host.js'

type Core = { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
type PullPage = { changes: Array<{ cursor: string }>; next_cursor: string; has_more: boolean }
type SyncAction = { action: 'enable-auto' }

export function createDesktopProjectSync(core: Core, request: typeof fetch, onChange?: () => void) {
  return async function synchronize(session: RemoteSession, action?: SyncAction): Promise<ProjectSyncStatus> {
    const send = bindRemoteSession(request)(session)
    if (!send || session.provider !== 'official-saas') throw new DesktopError('invalid_request', '需要咕咕 SaaS 会话')
    const account = JSON.stringify([session.origin, session.accountId])
    const local = <T>(params: Record<string, unknown>) => core.request<T>('projects.sync.desktop', { ...params, account })
    if (action) await local(action)
    const status = await local<ProjectSyncStatus & { cursor?: string }>({ action: 'status' })
    if (!status.bound) return status

    async function json(path: string, init: RequestInit = {}) {
      const response = await send!('/api/v1/sync/projects/' + path, { ...init, signal: AbortSignal.timeout(12_000) })
      if (path === 'push' && (response.status === 413 || response.status === 422)) {
        await response.body?.cancel()
        return { rejected: true }
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new DesktopError('storage_error', '项目同步失败，请稍后重试')
      }
      return await readRemoteJson(response, 4 * 1024 * 1024)
    }

    try {
      if (status.initialized) {
        if (status.automatic) await local({ action: 'enroll' })
        for (let i = 0; i < 100; i++) {
          const mutation = await local<Record<string, unknown> | null>({ action: 'prepare' })
          if (!mutation) break
          const response = await json('push', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mutations: [mutation] }),
          }) as { rejected?: boolean; results?: Array<{ mutation_id?: string }> } | null
          if (response?.rejected) {
            await local({ action: 'reject', mutationId: mutation.mutation_id })
            continue
          }
          const result = response?.results?.[0]
          if (response?.results?.length !== 1 || !result || result.mutation_id !== mutation.mutation_id)
            throw new DesktopError('storage_error', '云端项目同步回执无效')
          if (await local({ action: 'receipt', result })) onChange?.()
        }
      }
      let cursor = status.cursor ?? '0'
      for (let page = 0; page < 100; page++) {
        const response = await json('pull?limit=20&cursor=' + encodeURIComponent(cursor)) as PullPage | null
        if (!response || !Array.isArray(response.changes) || typeof response.has_more !== 'boolean')
          throw new DesktopError('storage_error', '云端项目变更无效')
        for (const change of response.changes) {
          if (!change || typeof change.cursor !== 'string' || !/^\d{1,19}$/u.test(change.cursor) ||
            BigInt(change.cursor) <= BigInt(cursor)) throw new DesktopError('storage_error', '云端项目游标无效')
          if (await local({ action: 'change', cursor: change.cursor, change })) onChange?.()
          cursor = change.cursor
        }
        if (response.next_cursor !== cursor || (response.has_more && !response.changes.length))
          throw new DesktopError('storage_error', '云端项目分页无效')
        if (!response.has_more) {
          if (!status.initialized) {
            await local({ action: 'initial-complete', cursor })
            if (status.automatic) return synchronize(session)
          }
          return await local<ProjectSyncStatus>({ action: 'status' })
        }
      }
    } catch {
      return { ...await local<ProjectSyncStatus>({ action: 'status' }), unavailable: true }
    }
    return { ...await local<ProjectSyncStatus>({ action: 'status' }), unavailable: true }
  }
}

/** 合并写入触发和定时拉取；在同步期间发生的写入会再触发一轮。 */
export function createProjectSyncSchedule(canRun: () => boolean = () => true) {
  let sync: (() => Promise<unknown>) | undefined
  let scheduled: ReturnType<typeof setTimeout> | undefined
  let running = false
  let pending = false
  let stopped = false
  const wake = () => {
    if (!sync || stopped || !canRun()) return
    if (running) {
      pending = true
      return
    }
    if (scheduled) return
    scheduled = setTimeout(async () => {
      scheduled = undefined
      if (stopped || !canRun() || !sync) return
      running = true
      try { await sync() } catch { /* 下一轮重试，保留本地同步队列。 */ }
      finally {
        running = false
        if (pending) {
          pending = false
          wake()
        }
      }
    }, 300)
    scheduled.unref()
  }
  const timer = setInterval(() => { if (!running) wake() }, 5_000)
  timer.unref()
  return {
    register(operation: () => Promise<unknown>) { sync = operation; wake() },
    wake,
    stop() {
      stopped = true
      clearInterval(timer)
      clearTimeout(scheduled)
    },
  }
}
