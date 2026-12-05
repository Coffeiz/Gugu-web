import { createRemoteByokClient, RemoteByokError } from '@gugu/core/byok/client'
import { byokCommand, byokTarget } from '@gugu/core/byok/contracts'
import { bindRemoteSession, createRemoteAuthClient, RemoteAuthError } from '@gugu/auth/client'
import { onlineDevicePlatformSchema, remoteLoginInputSchema, type RemoteAccountState, type RemoteLoginInput, type RemoteSession, type RemoteUser } from '@gugu/auth/contracts'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { DesktopOnlineDevices } from '@gugu/desktop-contracts'
import { DesktopError } from '../core-host.js'
import type { createDesktopProjectSync } from './project-sync.js'
import type { createDesktopMemorySync } from './memory-sync.js'
import type { createTaskNoticeSync } from './task-notice-sync.js'
import type { createRemoteSessionStore } from './store.js'

export function createRemoteAccountHandlers(
  store: ReturnType<typeof createRemoteSessionStore>,
  client = createRemoteAuthClient(),
  byok = createRemoteByokClient(bindRemoteSession()),
  getDeviceId?: () => Promise<string>,
  projectSync?: ReturnType<typeof createDesktopProjectSync>,
  registerBackgroundSync?: (sync: () => Promise<unknown>) => void,
  taskNotices?: ReturnType<typeof createTaskNoticeSync>,
  memorySync?: Pick<ReturnType<typeof createDesktopMemorySync>, 'configure'>,
) {
  // 登录切换、恢复和退出一次只执行一个，避免旧请求清掉新会话。
  let tail: Promise<unknown> = Promise.resolve()
  function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation)
    tail = result.catch(() => {})
    return result
  }

  registerBackgroundSync?.(() => run(async () => {
    const session = await store.read()
    if (!session || (session.provider !== 'official-saas' && !session.projectSync)) return
    const [notices, projects] = await Promise.allSettled([taskNotices?.push(session), projectSync?.(session)])
    if (notices.status === 'rejected') throw notices.reason
    if (projects.status === 'rejected') throw projects.reason
    if (projects.value?.unavailable) throw new Error('Project sync unavailable')
  }))

  async function memoryStatus(session: RemoteSession) {
    return session.memorySync ? (await client.memorySyncSetting(session).catch(() => undefined)) : undefined
  }

  async function setMemoryPreference(value: { origin?: unknown; accountId?: unknown; enabled?: unknown }): Promise<RemoteAccountState> {
    const session = await store.read()
    if (!session) return { state: 'signed-out' }
    if (session.origin !== value.origin || session.accountId !== value.accountId)
      throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
    if (!session.memorySync || typeof value.enabled !== 'boolean')
      throw new DesktopError('invalid_request', '记忆同步设置无效')
    const user = await client.restore(session)
    const memorySyncEnabled = await (memorySync ?? { configure: client.memorySyncSetting }).configure(session, value.enabled)
    return { state: 'connected', origin: session.origin, user, memorySyncEnabled }
  }

  async function connected(session: RemoteSession, user: RemoteUser, action?: Parameters<NonNullable<typeof projectSync>>[1]):
    Promise<Extract<RemoteAccountState, { state: 'connected' }>> {
    const state = { state: 'connected' as const, origin: session.origin, user, memorySyncEnabled: await memoryStatus(session) }
    if (session.provider !== 'official-saas') {
      if (!session.projectSync || !projectSync) return state
      const sync = await projectSync(session, action)
      const taskNoticesEnabled = !session.taskNoticeSync ? undefined
        : action?.action === 'enable-all' && sync.bound && sync.workspace?.bound
          ? await taskNotices?.configure(session, true)
          : await taskNotices?.enabled(session)
      return { ...state, enterpriseProjects: true, enterpriseWorkspace: session.workspaceSync,
        enterpriseTaskNotices: session.taskNoticeSync, projectSync: sync, taskNoticesEnabled }
    }
    void client.recordSaasDesktopActivity(session).catch(() => { /* 活跃统计不影响账号连接。 */ })
    if (projectSync) {
      const sync = await projectSync(session, action)
      const taskNoticesEnabled = action?.action === 'enable-all' && sync.bound && sync.workspace?.bound
        ? await taskNotices?.configure(session, true)
        : await taskNotices?.enabled(session)
      return { ...state, provider: session.provider, projectSync: sync, taskNoticesEnabled }
    }
    try {
      return { ...state, provider: session.provider, projects: await client.saasProjects(session) }
    } catch {
      return { ...state, provider: session.provider, projectsUnavailable: true }
    }
  }

  return {
    [DESKTOP_CHANNELS.onlineDevices]: (page: unknown) => run<DesktopOnlineDevices>(async () => {
      if (typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 || page > 100_000)
        throw new DesktopError('invalid_request', '页码无效')
      const session = await store.read()
      try {
        if (!session) {
          if (!getDeviceId) throw new Error('本机设备标识不可用')
          const platform = onlineDevicePlatformSchema.safeParse(process.platform)
          return { localDevice: { device_id: await getDeviceId(), platform: platform.success ? platform.data : null } }
        }
        return await client.onlineDevices(session, page)
      } catch {
        throw new DesktopError('storage_error', '无法读取在线设备')
      }
    }),
    [DESKTOP_CHANNELS.remoteByok]: (target: unknown, value: unknown) => run(async () => {
      const command = byokCommand.safeParse(value)
      const expected = byokTarget.safeParse(target)
      if (!command.success || !expected.success) throw new DesktopError('invalid_request', '凭据参数无效')
      const session = await store.read()
      if (!session) throw new DesktopError('session_expired', '请先登录远程服务器')
      if (session.origin !== expected.data.origin || session.accountId !== expected.data.accountId) {
        throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
      }
      try {
        return await byok(session, command.data)
      } catch (error) {
        if (error instanceof RemoteByokError) throw new DesktopError(error.code, error.message)
        throw error
      }
    }),
    [DESKTOP_CHANNELS.remoteAccount]: (value?: unknown): Promise<RemoteAccountState> => run(async () => {
      let action: Parameters<NonNullable<typeof projectSync>>[1]
      const input = value as { action?: unknown; displayName?: unknown; enabled?: unknown; origin?: unknown; accountId?: unknown } | null | undefined
      if (input?.action === 'set-memory-sync') return setMemoryPreference(input)
      const profile = input?.action === 'refresh-profile' || input?.action === 'save-profile'
      if (value !== undefined) {
        if (input?.action === 'enable-auto' || input?.action === 'enable-workspace' || input?.action === 'enable-all')
          action = { action: input.action }
        else if (!profile) throw new DesktopError('invalid_request', '账号操作无效')
      }
      const session = await store.read()
      if (!session) return { state: 'signed-out' }
      if (action || profile) {
        const target = value as { origin?: unknown; accountId?: unknown }
        if ((session.provider !== 'official-saas' && (profile || (action && !session.projectSync)))
          || session.origin !== target.origin || session.accountId !== target.accountId)
          throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
      }
      const displayName = input?.displayName
      if (input?.action === 'save-profile' && displayName !== null &&
          (typeof displayName !== 'string' || [...displayName].length > 100 || displayName.includes(String.fromCharCode(0))))
        throw new DesktopError('invalid_request', '显示名称格式无效')
      try {
        const user = input?.action === 'save-profile'
          ? await client.updateProfile(session, typeof displayName === 'string' ? displayName.trim() || null : null)
          : await client.restore(session)
        if (profile) return { state: 'connected', origin: session.origin, user, provider: 'official-saas' }
        return connected(session, user, action)
      } catch (error) {
        if (error instanceof RemoteAuthError && error.code === 'session_expired') {
          await store.clear()
          return { state: 'expired', origin: session.origin }
        }
        if (input?.action === 'save-profile') throw new DesktopError('storage_error', '无法保存 SaaS 账号资料')
        return { state: 'offline', origin: session.origin }
      }
    }),
    [DESKTOP_CHANNELS.remoteLogin]: (value: unknown): Promise<RemoteAccountState> => {
      const input = remoteLoginInputSchema.safeParse(value)
      if (!input.success) return Promise.reject(new DesktopError('invalid_request', '请填写服务器地址、账号和密码'))
      return login(input.data)
    },
    [DESKTOP_CHANNELS.remoteLogout]: (): Promise<RemoteAccountState> => run(async () => {
      const session = await store.read()
      if (session?.provider === 'official-saas') {
        await taskNotices?.configure(session, false)
        await client.logoutSaas(session)
      } else if (session?.projectSync) {
        await client.logoutEnterprise(session)
        if (session.taskNoticeSync) await taskNotices?.configure(session, false)
      }
      await store.clear()
      return { state: 'signed-out' }
    }),
  }

  function login(input: RemoteLoginInput): Promise<RemoteAccountState> {
    return run(async () => {
      try {
        const { session, user } = await client.login(input, await getDeviceId?.())
        await taskNotices?.rebind(session)
        await store.write(session)
        return connected(session, user)
      } catch (error) {
        if (error instanceof RemoteAuthError) throw new DesktopError(error.code, error.message)
        throw error
      }
    })
  }
}
