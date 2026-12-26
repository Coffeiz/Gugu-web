import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import type { ProjectSyncStatus, RemoteSession } from '@gugu/auth/contracts'
import { DesktopError } from '../../core-host.js'

type Core = { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
type PullPage = { changes: Array<{ cursor: string }>; next_cursor: string; has_more: boolean }
type SyncAction = { action: 'enable-auto' | 'enable-workspace' | 'enable-all' | 'disable-all' }
type SyncResource = 'projects' | 'workspace' | 'contacts'
export type SyncWake = 'pull-contacts' | 'push-contacts' | 'catch-up' | 'pull-projects' | 'pull-workspace' | 'push-projects' | 'push-workspace' | 'push-local' | 'notices'
type SyncMode = 'both' | 'push' | 'pull' | 'seed'
type LocalStatus = ProjectSyncStatus & { cursor?: string; receiveOnly?: boolean; canvasSeedOnly?: boolean }

export function createDesktopProjectSync(core: Core, request: typeof fetch, onChange?: () => void) {
  const projects = createSync(core, request, 'projects')
  const contacts = createSync(core, request, 'contacts')
  const workspace = createSync(core, request, 'workspace')
  let tail: Promise<unknown> = Promise.resolve()
  function run<T>(work: () => Promise<T>) {
    const task = tail.then(work)
    tail = task.catch(() => {})
    return task
  }
  async function eligible(session: RemoteSession): Promise<boolean> {
    if (session.provider !== 'managed') return true
    const send = bindRemoteSession(request)(session)
    if (!send) throw new DesktopError('unavailable', '无法检查同步资格')
    const response = await send('/api/v1/sync/entitlement', { signal: AbortSignal.timeout(5000) })
    if (!response.ok) {
      await response.body?.cancel()
      throw new DesktopError('unavailable', '无法检查同步资格')
    }
    const result = await response.json() as { allowed?: boolean }
    if (typeof result.allowed !== 'boolean') throw new DesktopError('unavailable', '无法检查同步资格')
    return result.allowed
  }
  const membershipRequired = { bound: false, initialized: false, membershipRequired: true } as const
  const synchronize = (session: RemoteSession, action?: SyncAction): Promise<ProjectSyncStatus> => run(async () => {
    let changed = false
    const markChanged = () => { changed = true }
    try {
      if (action?.action === 'disable-all') {
        const account = JSON.stringify([session.origin, session.accountId])
        await core.request('projects.sync.desktop', { action: 'disable-auto', account })
        if (session.contactSync) await core.request('workspace.sync.desktop', { action: 'disable-auto', account, contacts: true })
        if (session.workspaceSync) await core.request('workspace.sync.desktop', { action: 'disable-auto', account })
        const status = await core.request<ProjectSyncStatus>('projects.sync.desktop', { action: 'status', account })
        return status
      }
      if (!await eligible(session)) return membershipRequired
      if (!action) {
        const account = JSON.stringify([session.origin, session.accountId])
        const current = await core.request<LocalStatus>('projects.sync.desktop', { action: 'status', account })
        if (!current.bound) action = { action: session.workspaceSync ? 'enable-all' : 'enable-auto' }
      }
      if (!session.workspaceSync)
        return await projects(session, action?.action === 'enable-auto' || action?.action === 'enable-all', markChanged)
      if (action?.action === 'enable-all') {
        if (!session.projectSync || !bindRemoteSession(request)(session))
          throw new DesktopError('invalid_request', '当前服务器未开启相应同步能力')
        const account = JSON.stringify([session.origin, session.accountId])
        await core.request('projects.sync.desktop', { action: 'enable-auto', account })
        await core.request('workspace.sync.desktop', { action: 'enable-auto', account, canvas: true })
      }
      const projectStatus = await projects(session, action?.action === 'enable-auto', markChanged)
      if (!projectStatus.bound) return projectStatus
      const state = await workspace(session, action?.action === 'enable-workspace', markChanged)
      if (state.bound && session.contactSync) {
        const result = await contacts(session, true, markChanged)
        state.unavailable ||= result.unavailable
        state.rejectedCount = (state.rejectedCount ?? 0) + (result.rejectedCount ?? 0)
      }
      return { ...projectStatus, workspace: state }
    } finally {
      if (changed) onChange?.()
    }
  })
  return Object.assign(synchronize, {
    background(session: RemoteSession, work: ReadonlySet<SyncWake>, onCatchUp?: (status: ProjectSyncStatus) => Promise<void>) {
      if (work.has('catch-up')) return synchronize(session).then(async status => {
        if (status.unavailable || status.workspace?.unavailable) throw new Error('同步暂未完成')
        await onCatchUp?.(status)
      })
      return run(async () => {
        let changed = false
        let unavailable = false
        const markChanged = () => { changed = true }
        try {
          for (const [resource, sync, enabled] of [
            ['contacts', contacts, session.contactSync],
            ['projects', projects, session.projectSync],
            ['workspace', workspace, session.workspaceSync],
          ] as const) {
            if (!enabled) continue
            const push = work.has('push-local') || work.has(`push-${resource}`)
            const pull = work.has(`pull-${resource}`)
            if (!push && !pull) continue
            const status = await sync(session, false, markChanged, push && pull ? 'both' : push ? 'push' : 'pull')
            unavailable ||= status.unavailable === true
          }
          if (unavailable) throw new Error('同步暂未完成')
        } finally {
          if (changed) onChange?.()
        }
      })
    },
    async status(session: RemoteSession): Promise<ProjectSyncStatus> {
      try {
        if (!await eligible(session)) return membershipRequired
      } catch {
        return { bound: false, initialized: false, unavailable: true }
      }
      const account = JSON.stringify([session.origin, session.accountId])
      const state = await core.request<LocalStatus>('projects.sync.desktop', { action: 'status', account })
      if (!state.bound || state.receiveOnly) return { ...state, bound: false }
      if (!session.workspaceSync) return state
      const workspace = await core.request<LocalStatus>('workspace.sync.desktop', { action: 'status', account })
      const contact = session.contactSync && await core.request<LocalStatus>('workspace.sync.desktop', { action: 'status', account, contacts: true })
      return { ...state, workspace: { ...workspace, bound: workspace.bound && !workspace.receiveOnly,
        rejectedCount: (workspace.rejectedCount ?? 0) + (contact?.rejectedCount ?? 0),
        canvasEnabled: workspace.canvasEnabled && !workspace.canvasSeedOnly } }
    },
    seed<T>(session: RemoteSession, push: () => Promise<T>, signal: AbortSignal) {
      return run(async () => {
        signal.throwIfAborted()
        if (!await eligible(session)) throw new DesktopError('unsupported', '当前账号没有同步权限')
        const account = JSON.stringify([session.origin, session.accountId])
        if (!session.projectSync || !session.workspaceSync)
          throw new DesktopError('unsupported', '当前服务器未开启项目和工作区同步')
        await core.request('projects.sync.desktop', { action: 'bind-seed', account })
        await core.request('workspace.sync.desktop', { action: 'bind-seed', account })
        let changed = false
        const markChanged = () => { changed = true }
        if (session.contactSync) await core.request('workspace.sync.desktop', { action: 'bind-seed', account, contacts: true })
        async function pull() {
          for (const synchronizeResource of session.contactSync ? [contacts, projects, workspace] : [projects, workspace]) {
            signal.throwIfAborted()
            const status = await synchronizeResource(session, false, markChanged, 'seed')
            if (!status.bound || status.unavailable) throw new DesktopError('unavailable', '无法读取账号的同步数据，请重试')
          }
        }
        try {
          await pull()
          try { return await push() }
          finally { if (!signal.aborted) await pull() }
        } finally {
          if (changed) onChange?.()
        }
      })
    },
  })
}

function createSync(core: Core, request: typeof fetch, resource: SyncResource) {
  return async function synchronize(session: RemoteSession, enable: boolean, onChange: () => void, mode: SyncMode = 'both'): Promise<ProjectSyncStatus> {
    const send = bindRemoteSession(request)(session)
    if (!send || !(resource === 'projects' ? session.projectSync : resource === 'contacts' ? session.contactSync : session.workspaceSync)) throw new DesktopError('invalid_request', '当前服务器未开启相应同步能力')
    const account = JSON.stringify([session.origin, session.accountId])
    const local = <T>(params: Record<string, unknown>) => core.request<T>(
      resource === 'projects' ? 'projects.sync.desktop' : 'workspace.sync.desktop',
      { ...params, account, ...(resource === 'contacts' && { contacts: true }) })
    if (enable) await local({ action: 'enable-auto' })
    const status = await local<LocalStatus>({ action: 'status' })
    if (!status.bound) return status
    if (status.receiveOnly && mode !== 'seed') return { ...status, bound: false }

    async function json(path: string, init: RequestInit = {}) {
      const response = await send!('/api/v1/sync/' + resource + '/' + path, { ...init, signal: AbortSignal.timeout(12_000) })
      if (path === 'push' && (response.status === 413 || response.status === 422)) {
        await response.body?.cancel()
        return { rejected: true }
      }
      if (!response.ok) {
        await response.body?.cancel()
        throw new DesktopError('storage_error', '同步失败，请稍后重试')
      }
      return await readRemoteJson(response, 4 * 1024 * 1024)
    }

    async function apply(action: Record<string, unknown>) {
      const encoded = JSON.stringify(action)
      if (resource === 'projects' || encoded.length <= 32_000) return local(action)
      let changed: unknown
      for (let offset = 0; offset < encoded.length; offset += 32_000) {
        const chunk = encoded.slice(offset, offset + 32_000)
        changed = await local({ action: 'transfer', offset, chunk, final: offset + chunk.length === encoded.length })
      }
      return changed
    }

    try {
      if (status.initialized && (mode === 'both' || mode === 'push')) {
        if (status.automatic) await local({ action: 'enroll' })
        for (let i = 0; i < 100; i++) {
          const mutation = await local<Record<string, unknown> | null>({ action: 'prepare' })
          if (!mutation) {
            if (mode === 'push') return await local<ProjectSyncStatus>({ action: 'status' })
            break
          }
          let body = JSON.stringify(resource === 'projects' ? { mutations: [mutation] } : mutation)
          if (resource !== 'projects' && typeof mutation.transferLength === 'number') {
            body = ''
            while (body.length < mutation.transferLength) {
              const chunk = await local<string | null>({ action: 'read-pending', offset: body.length })
              if (!chunk) throw new DesktopError('storage_error', '同步队列分段不完整')
              body += chunk
            }
          }
          const response = await json('push', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body,
          }) as { rejected?: boolean; results?: Array<{ mutation_id?: string }> } | null
          if (response?.rejected) {
            await local({ action: 'reject', mutationId: mutation.mutation_id })
            continue
          }
          const result = response?.results?.[0]
          if (response?.results?.length !== 1 || !result || result.mutation_id !== mutation.mutation_id)
            throw new DesktopError('storage_error', '云端项目同步回执无效')
          if (await apply({ action: 'receipt', result })) onChange?.()
        }
        if (mode === 'push') {
          // 队列较大时保留后续工作，由调度器退避继续。
          return { ...await local<ProjectSyncStatus>({ action: 'status' }), unavailable: true }
        }
      }
      let cursor = status.cursor ?? '0'
      for (let page = 0; page < 100; page++) {
        const response = await json('pull?limit=' + (resource === 'projects' ? '20' : '10') + '&cursor=' + encodeURIComponent(cursor) + (resource === 'workspace' && status.canvasEnabled && (mode === 'seed' || !status.canvasSeedOnly) ? '&canvas=1' : '')) as PullPage | null
        if (!response || !Array.isArray(response.changes) || typeof response.has_more !== 'boolean')
          throw new DesktopError('storage_error', '云端项目变更无效')
        for (const change of response.changes) {
          if (!change || typeof change.cursor !== 'string' || !/^\d{1,19}$/u.test(change.cursor) ||
            BigInt(change.cursor) <= BigInt(cursor)) throw new DesktopError('storage_error', '云端项目游标无效')
          if (await apply({ action: 'change', cursor: change.cursor, change })) onChange?.()
          cursor = change.cursor
        }
        if (response.next_cursor !== cursor || (response.has_more && !response.changes.length))
          throw new DesktopError('storage_error', '云端项目分页无效')
        if (!response.has_more) {
          if (!status.initialized) {
            await local({ action: 'initial-complete', cursor })
            if (status.automatic && (mode === 'both' || mode === 'push')) return synchronize(session, false, onChange)
          }
          const latest = await local<LocalStatus>({ action: 'status' })
          return latest.canvasSeedOnly && mode !== 'seed' ? { ...latest, canvasEnabled: false } : latest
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
  let sync: ((work: ReadonlySet<SyncWake>) => Promise<unknown>) | undefined
  let scheduled: ReturnType<typeof setTimeout> | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let retryDelay = 5_000
  let eventsConnected = false
  let running = false
  const pending = new Set<SyncWake>()
  let stopped = false
  const schedule = () => {
    if (!sync || stopped || !canRun() || running || scheduled || !pending.size) return
    scheduled = setTimeout(async () => {
      scheduled = undefined
      if (stopped || !canRun() || !sync) return
      const work = new Set(pending)
      pending.clear()
      running = true
      try {
        await sync(work)
        retryDelay = 5_000
      } catch {
        if (!stopped) {
          for (const reason of work) pending.add(reason)
          retry = setTimeout(() => { retry = undefined; schedule() }, retryDelay)
          retry.unref()
          retryDelay = Math.min(retryDelay * 2, 60_000)
        }
      } finally {
        running = false
        if (!retry) schedule()
      }
    }, 300)
    scheduled.unref()
  }
  const wake = (reason: SyncWake = 'catch-up') => {
    if (stopped) return
    pending.add(reason)
    if (!retry) schedule()
  }
  const timer = setInterval(() => { if (!eventsConnected && !running) wake() }, 5_000)
  timer.unref()
  return {
    register(operation: (work: ReadonlySet<SyncWake>) => Promise<unknown>) { sync = operation; wake() },
    wake,
    setEventsConnected(connected: boolean) { eventsConnected = connected },
    stop() {
      stopped = true
      clearInterval(timer)
      clearTimeout(scheduled)
      clearTimeout(retry)
    },
  }
}
