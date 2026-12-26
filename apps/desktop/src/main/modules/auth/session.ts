import { createRemoteByokClient, RemoteByokError } from '@gugu/core/byok/client'
import { byokCommand, byokTarget } from '@gugu/core/byok/contracts'
import { bindRemoteSession, createRemoteAuthClient, remoteServerOrigin, RemoteAuthError } from '@gugu/auth/client'
import { onlineDevicePlatformSchema, remoteAccountDeleteSchema, remotePasswordChangeSchema, remoteLoginInputSchema, remoteRegistrationCodeInputSchema, remoteRegistrationInputSchema, remoteServerTargetSchema, type RemoteCreditBalances, type RemoteAccountState, type RemoteLoginInput, type RemoteSession, type RemoteUser } from '@gugu/auth/contracts'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { DesktopOnlineDevices } from '@gugu/desktop-contracts'
import { DesktopError } from '../../core-host.js'
import type { createDesktopProjectSync, SyncWake } from './project-sync.js'
import type { createDesktopMemorySync } from './memory-sync.js'
import type { createTaskNoticeSync } from './task-notice-sync.js'
import type { createRemoteSessionStore } from './store.js'

export function createRemoteAccountHandlers(
  store: ReturnType<typeof createRemoteSessionStore>,
  client = createRemoteAuthClient(),
  byok = createRemoteByokClient(bindRemoteSession()),
  getDeviceId?: () => Promise<string>,
  projectSync?: ReturnType<typeof createDesktopProjectSync>,
  registerBackgroundSync?: (sync: (work: ReadonlySet<SyncWake>) => Promise<unknown>) => void,
  taskNotices?: ReturnType<typeof createTaskNoticeSync>,
  memorySync?: Pick<ReturnType<typeof createDesktopMemorySync>, 'configure'>,
  switchWorkspace?: (session: RemoteSession | null, options?: { removePreviousDatabase: true }) => Promise<boolean>,
  holdWorkspaceForAccountChange?: () => () => void,
  rememberCreditBalances?: (session: RemoteSession, balances: RemoteCreditBalances) => void,
) {
  // 只串行化工作区和本地凭据切换，远端读取与同步不占用切换队列。
  let tail: Promise<unknown> = Promise.resolve()
  let creditReadRevision = 0
  function target(server?: string) {
    if (server !== undefined) return remoteServerOrigin(server)
    const configured = process.env.GUGU_CLOUD_ORIGIN?.trim()
    if (!configured) throw new DesktopError('unsupported', '此构建未配置默认服务器地址')
    const origin = remoteServerOrigin(configured)
    // 本机回环的开发服务器允许 HTTP；其余默认服务器必须是 HTTPS，避免凭据明文传输。
    if (!origin.startsWith('https://') && !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/u.test(origin))
      throw new DesktopError('invalid_request', '默认服务器需要 HTTPS')
    return origin
  }

  async function remote<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation() }
    catch (error) {
      if (error instanceof RemoteAuthError) throw new DesktopError(error.code, error.message)
      throw error
    }
  }

  function run<T>(operation: () => Promise<T>): Promise<T> {
    const result = tail.then(operation)
    tail = result.catch(() => {})
    return result
  }

  async function signedOut(workspaceChanged?: true): Promise<RemoteAccountState> {
    const lastCustomServer = await store.lastCustomServer()
    return { state: 'signed-out', ...(lastCustomServer && { lastCustomServer }), ...(workspaceChanged && { workspaceChanged }) }
  }

  async function isCurrent(session: RemoteSession) {
    const current = await store.read()
    return current?.token === session.token && current.origin === session.origin && current.accountId === session.accountId
  }

  registerBackgroundSync?.(async work => {
    const session = await store.read()
    if (!session) return
    const [notices, projects] = await Promise.allSettled([
      session.taskNoticeSync && (work.has('notices') || work.has('catch-up')) && taskNotices?.push(session),
      session.projectSync && projectSync?.background(session, work, async status => {
        if (!session.taskNoticeSync || !taskNotices || !status.automatic || !status.bound
          || (session.workspaceSync && !status.workspace?.bound) || !await isCurrent(session)) return
        if (!await taskNotices.enabled(session)) await taskNotices.configure(session, true)
      }),
    ])
    if (notices.status === 'rejected') throw notices.reason
    if (projects.status === 'rejected') throw projects.reason
  })

  async function memoryStatus(session: RemoteSession) {
    return session.memorySync ? (await client.memorySyncSetting(session).catch(() => undefined)) : undefined
  }

  async function setMemoryPreference(value: { origin?: unknown; accountId?: unknown; enabled?: unknown }): Promise<RemoteAccountState> {
    const session = await store.read()
    if (!session) return signedOut()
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
    const managed = session.provider === 'managed'
    if (managed) void client.recordDesktopActivity(session).catch(() => { /* 活跃统计不影响账号连接。 */ })
    const account = { ...state, ...(managed ? { provider: 'managed' as const } : {}),
      workspaceSeedAvailable: session.projectSync && session.workspaceSync ? true as const : undefined }
    if (!session.projectSync) return account
    if (projectSync) {
      const sync = await (action ? projectSync(session, action) : projectSync.status(session))
      const taskNoticesEnabled = !session.taskNoticeSync ? undefined
        : action?.action === 'enable-all' && sync.bound && (!session.workspaceSync || sync.workspace?.bound)
          ? await taskNotices?.configure(session, true)
          : action?.action === 'disable-all' ? await taskNotices?.configure(session, false) : await taskNotices?.enabled(session)
      return { ...account, ...(!managed ? { enterpriseProjects: true as const, enterpriseWorkspace: session.workspaceSync,
        enterpriseTaskNotices: session.taskNoticeSync } : {}), projectSync: sync, taskNoticesEnabled }
    }
    if (!managed) return account
    try {
      return { ...account, projects: await client.managedProjects(session) }
    } catch {
      return { ...account, projectsUnavailable: true }
    }
  }

  return {
    [DESKTOP_CHANNELS.remoteCreditBalances]: async () => {
      const session = await store.read()
      if (session?.provider !== 'managed') return null
      const revision = ++creditReadRevision
      const balances = await remote(() => client.creditBalances(session))
      if (!await isCurrent(session)) return null
      if (revision === creditReadRevision) rememberCreditBalances?.(session, balances)
      return balances
    },
    [DESKTOP_CHANNELS.onlineDevices]: async (page: unknown): Promise<DesktopOnlineDevices> => {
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
    },
    [DESKTOP_CHANNELS.remoteByok]: async (target: unknown, value: unknown) => {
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
    },
    [DESKTOP_CHANNELS.remoteAccount]: async (value?: unknown): Promise<RemoteAccountState> => {
      let action: Parameters<NonNullable<typeof projectSync>>[1]
      const input = value as { action?: unknown; displayName?: unknown; emailSubscribed?: unknown; server?: unknown; enabled?: unknown; origin?: unknown; accountId?: unknown } | null | undefined
      if (input?.action === 'remembered-login') {
        const parsed = remoteServerTargetSchema.strict().safeParse(input.server === undefined ? {} : { server: input.server })
        if (!parsed.success) throw new DesktopError('invalid_request', '服务器地址无效')
        const rememberedUsername = await store.lastLogin(parsed.data.server)
        const saved = rememberedUsername ? await store.readPassword(parsed.data.server) : null
        const rememberedPassword = saved?.username === rememberedUsername ? saved?.password : undefined
        return { state: 'signed-out', ...(rememberedUsername && { rememberedUsername }),
          ...(rememberedPassword && { rememberedPassword }) }
      }
      if (input?.action === 'cached-profile' || input?.action === 'cached-sync-status') {
        const session = await store.read()
        if (!session) return signedOut()
        const includeSync = input.action === 'cached-sync-status' && session.projectSync
        const [user, sync] = await Promise.all([
          store.readProfile(session),
          includeSync ? projectSync?.status(session) : undefined,
        ])
        if (!await isCurrent(session)) return signedOut()
        if (!user) return { state: 'offline', origin: session.origin }
        return { state: 'connected', origin: session.origin, user,
          ...(session.provider === 'managed' ? { provider: 'managed' } : sync ? {
            enterpriseProjects: true, enterpriseWorkspace: session.workspaceSync,
          } : {}),
          ...(sync && { projectSync: sync }),
        }
      }
      if (input?.action === 'change-password') return changePassword(value)
      if (input?.action === 'delete-account') return deleteAccount(value)
      if (input?.action === 'set-memory-sync') return setMemoryPreference(input)
      const profile = input?.action === 'refresh-profile' || input?.action === 'save-profile'
      if (value !== undefined) {
        if (input?.action === 'enable-auto' || input?.action === 'enable-workspace' || input?.action === 'enable-all' || input?.action === 'disable-all')
          action = { action: input.action }
        else if (!profile) throw new DesktopError('invalid_request', '账号操作无效')
      }
      const session = await store.read()
      if (!session) return signedOut()
      if (action || profile) {
        const target = value as { origin?: unknown; accountId?: unknown }
        if ((action && !session.projectSync)
          || session.origin !== target.origin || session.accountId !== target.accountId)
          throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
      }
      const displayName = input?.displayName
      const emailSubscribed = input?.emailSubscribed
      const profilePatch: { displayName?: string | null; emailSubscribed?: boolean } = {}
      if (input?.action === 'save-profile') {
        if (displayName !== undefined) {
          if (displayName !== null && (typeof displayName !== 'string' || [...displayName].length > 100 || displayName.includes(String.fromCharCode(0))))
            throw new DesktopError('invalid_request', '显示名称格式无效')
          profilePatch.displayName = typeof displayName === 'string' ? displayName.trim() || null : null
        }
        if (emailSubscribed !== undefined) {
          if (typeof emailSubscribed !== 'boolean')
            throw new DesktopError('invalid_request', '邮件订阅参数无效')
          profilePatch.emailSubscribed = emailSubscribed
        }
        if (!('displayName' in profilePatch) && !('emailSubscribed' in profilePatch))
          throw new DesktopError('invalid_request', '缺少可更新的账号资料字段')
      }
      try {
        const user = input?.action === 'save-profile'
          ? await client.updateProfile(session, profilePatch)
          : await client.restore(session)
        if (!await isCurrent(session)) return signedOut()
        void store.rememberProfile(session, user).catch(() => {})
        if (profile) return { state: 'connected', origin: session.origin, user,
          ...(session.provider === 'managed' && { provider: 'managed' as const }) }
        const state = await connected(session, user, action)
        return await isCurrent(session) ? state : signedOut()
      } catch (error) {
        if (error instanceof RemoteAuthError && error.code === 'session_expired') {
          return run(async () => {
            if (!await isCurrent(session)) return signedOut()
            if (await switchWorkspace?.(null)) return { state: 'expired', origin: session.origin, workspaceChanged: true }
            await store.clear()
            return { state: 'expired', origin: session.origin }
          })
        }
        if (!await isCurrent(session)) return signedOut()
        if (input?.action === 'save-profile') throw new DesktopError('storage_error', '无法保存远程账号资料')
        return { state: 'offline', origin: session.origin }
      }
    },
    [DESKTOP_CHANNELS.remoteCapabilities]: (value: unknown) => remote(async () => {
      const input = remoteServerTargetSchema.strict().safeParse(value)
      if (!input.success) throw new DesktopError('invalid_request', '服务器地址无效')
      return client.discover(target(input.data.server))
    }),
    [DESKTOP_CHANNELS.remoteRegistrationCode]: (value: unknown) => remote(async () => {
      const input = remoteRegistrationCodeInputSchema.safeParse(value)
      if (!input.success) throw new DesktopError('invalid_request', '邮箱地址无效')
      return client.sendRegistrationCode(target(input.data.server), input.data.email)
    }),
    [DESKTOP_CHANNELS.remoteLogin]: (value: unknown): Promise<RemoteAccountState> => {
      const input = remoteLoginInputSchema.safeParse(value)
      if (!input.success) return Promise.reject(new DesktopError('invalid_request', '请填写服务器地址、账号和密码'))
      return login(input.data)
    },
    [DESKTOP_CHANNELS.remoteRegister]: (value: unknown) => remote(async () => {
      const input = remoteRegistrationInputSchema.safeParse(value)
      if (!input.success) throw new DesktopError('invalid_request', '注册信息格式无效')
      return client.register({ ...input.data, server: target(input.data.server) })
    }),
    [DESKTOP_CHANNELS.remoteLogout]: (): Promise<RemoteAccountState> => run(() => remote(async () => {
      const session = await store.read()
      if (session) {
        const profile = await store.readProfile(session)
        const customServer = await store.lastCustomServer()
        const server = customServer === session.origin ? customServer : undefined
        if (profile && !await store.lastLogin(server)) await store.rememberLogin(server, profile.username).catch(() => {})
      }
      const changed = await switchWorkspace?.(null)
      if (!changed) {
        await store.clear()
        if (session?.taskNoticeSync && !switchWorkspace)
          void taskNotices?.configure(session, false).catch(() => {})
      }
      // 本地工作区和凭据已切换。远端撤销失败不影响退出。
      if (session) void client.logout(session).catch(() => {})
      return signedOut(changed || undefined)
    })),
  }

  function changePassword(value: unknown): Promise<RemoteAccountState> {
    return run(() => remote(async () => {
      const input = remotePasswordChangeSchema.safeParse(value)
      if (!input.success) throw new DesktopError('invalid_request', '改密参数无效')
      const { origin, accountId, currentPassword, newPassword } = input.data
      const session = await store.read()
      if (!session || session.origin !== origin || session.accountId !== accountId)
        throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
      if (session.provider === 'managed' && newPassword.length < 8)
        throw new DesktopError('invalid_request', '新密码至少 8 位')
      const release = holdWorkspaceForAccountChange?.()
      try {
        await client.changePassword(session, currentPassword, newPassword)
      } finally {
        release?.()
      }
      try {
        const changed = await switchWorkspace?.(null)
        if (!changed) await store.clear()
        return signedOut(changed || undefined)
      } catch {
        throw new DesktopError('workspace_switch_failed', '密码已修改，本地工作区未能切换，请退出后用新密码登录')
      }
    }))
  }

  function deleteAccount(value: unknown): Promise<RemoteAccountState> {
    return run(() => remote(async () => {
      const input = remoteAccountDeleteSchema.safeParse(value)
      if (!input.success) throw new DesktopError('invalid_request', '注销参数无效')
      const session = await store.read()
      if (!session || session.origin !== input.data.origin || session.accountId !== input.data.accountId)
        throw new DesktopError('session_changed', '远程账号已切换，请重新打开账号页面')
      const release = holdWorkspaceForAccountChange?.()
      try {
        await client.deleteAccount(session, input.data.password)
      } finally {
        release?.()
      }
      try {
        const changed = await switchWorkspace?.(null, { removePreviousDatabase: true })
        if (!changed) await store.clear()
        return signedOut(changed || undefined)
      } catch {
        throw new DesktopError('workspace_switch_failed', '远程账号已注销，本地工作区未能切换，请使用退出登录重试')
      }
    }))
  }

  function login(input: RemoteLoginInput): Promise<RemoteAccountState> {
    return run(() => remote(async () => {
      const origin = target(input.server)
      const { session, user } = await client.login({ ...input, server: origin }, await getDeviceId?.())
      // 在切换窗口前保存，新的工作区使用同一安装级记录。
      await store.rememberLogin(input.server === undefined ? undefined : origin, input.username).catch(() => {})
      await store.savePassword(input.server === undefined ? undefined : origin,
        input.username, input.rememberPassword ? input.password : undefined).catch(() => {})
      const workspaceChanged = await switchWorkspace?.(session)
      if (!workspaceChanged) {
        await taskNotices?.rebind(session)
        await store.write(session)
      }
      await store.rememberProfile(session, user).catch(() => {})
      if (input.server !== undefined) {
        // 记录地址失败时保持已建立的会话可用。
        await store.rememberCustomServer(origin).catch(() => {})
      }
      return workspaceChanged ? { state: 'connected', origin: session.origin, user, workspaceChanged: true } : connected(session, user)
    }))
  }
}
