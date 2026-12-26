import {
  remoteCreditBalancesSchema, onlineDevicesSchema, remoteAccountDeleteSchema, remoteCapabilitiesSchema, remoteLoginInputSchema, remoteLoginResponseSchema, remoteRegistrationInputSchema, remoteSessionSchema, remoteUserSchema,
  type RemoteCapabilities, type RemoteLoginInput, type RemoteRegistrationInput, type RemoteSession, type RemoteUser,
} from './contracts.js'

export class RemoteAuthError extends Error {
  constructor(
    readonly code: 'invalid_request' | 'unsupported' | 'invalid_credentials' | 'account_disabled'
      | 'registration_conflict' | 'verification_failed' | 'rate_limited' | 'session_expired' | 'unavailable' | 'invalid_response',
    message: string,
  ) {
    super(message)
  }
}

export function remoteServerOrigin(server: string): string {
  let url: URL
  try { url = new URL(server.trim()) } catch {
    throw new RemoteAuthError('invalid_request', '请输入有效的服务器地址')
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash)
    throw new RemoteAuthError('invalid_request', '请输入服务器根地址')
  if (url.protocol === 'https:' || url.protocol === 'http:') return url.origin
  throw new RemoteAuthError('invalid_request', '服务器地址必须使用 HTTP 或 HTTPS')
}

export async function readRemoteJson(response: Response, maxBytes = 128 * 1024): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new RemoteAuthError('invalid_response', '服务器返回了无效的登录数据')
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      bytes += next.value.byteLength
      if (bytes > maxBytes) throw new RemoteAuthError('invalid_response', '服务器响应超过大小限制')
      text += decoder.decode(next.value, { stream: true })
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
  try { return JSON.parse(text + decoder.decode()) as unknown } catch {
    throw new RemoteAuthError('invalid_response', '服务器返回了无效的登录数据')
  }
}

export function createRemoteAuthClient(request: typeof fetch = fetch) {
  async function json(origin: string, path: 'login' | 'me' | 'users/me' | 'register' | 'registration-code' | 'capabilities', init: RequestInit = {}): Promise<unknown> {
    try {
      const response = await request(new URL(path === 'users/me' ? '/api/v1/users/me' : '/api/v1/auth/' + path, origin), {
        ...init, credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12_000),
      })
      if (!response.ok) {
        void response.body?.cancel().catch(() => {})
        if (path === 'register' && response.status === 409)
          throw new RemoteAuthError('registration_conflict', '用户名或邮箱已使用')
        if (path === 'register' && response.status === 400)
          throw new RemoteAuthError('verification_failed', '注册失败，请检查注册信息和邮箱验证码')
        if ((path === 'register' || path === 'registration-code') && response.status === 422)
          throw new RemoteAuthError('invalid_request', '注册信息格式无效')
        if (response.status === 401 || response.status === 403) {
          if (path === 'me' || path === 'users/me') throw new RemoteAuthError('session_expired', '远程会话已失效，请重新登录')
          if (response.status === 401) throw new RemoteAuthError('invalid_credentials', '账号或密码错误')
          throw new RemoteAuthError('account_disabled', '服务器拒绝登录，请检查账号状态')
        }
        if (response.status === 429) throw new RemoteAuthError('rate_limited', '登录尝试过多，请稍后再试')
        throw new RemoteAuthError('unavailable', '远程服务器暂不可用')
      }
      return await readRemoteJson(response)
    } catch (error) {
      if (error instanceof RemoteAuthError) throw error
      throw new RemoteAuthError('unavailable', '无法安全连接远程服务器，请检查地址和网络')
    }
  }

  async function restore(session: RemoteSession): Promise<RemoteUser> {
    const parsed = remoteSessionSchema.safeParse(session)
    if (!parsed.success || remoteServerOrigin(parsed.data.origin) !== parsed.data.origin)
      throw new RemoteAuthError('invalid_request', '远程会话格式无效')
    const response = await json(parsed.data.origin, 'me', {
      headers: { Authorization: 'Bearer ' + parsed.data.token },
    })
    const user = remoteUserSchema.safeParse(response)
    if (!user.success) throw new RemoteAuthError('invalid_response', '服务器返回了无效的账号资料')
    if (user.data.id !== parsed.data.accountId || !user.data.isActive)
      throw new RemoteAuthError('session_expired', '远程会话已失效，请重新登录')
    return user.data
  }

  async function discover(server: string): Promise<RemoteCapabilities> {
    const result = remoteCapabilitiesSchema.safeParse(await json(remoteServerOrigin(server), 'capabilities'))
    if (!result.success) throw new RemoteAuthError('invalid_response', '服务器能力响应无效')
    return result.data
  }

  return {
    async creditBalances(session: RemoteSession) {
      const send = bindRemoteSession(request)(session)
      if (!send) throw new RemoteAuthError('invalid_request', '远程会话格式无效')
      const response = await send('/api/v1/billing/credits', { signal: AbortSignal.timeout(5_000) })
      if (!response.ok) {
        await response.body?.cancel()
        throw new RemoteAuthError('unavailable', '积分余额暂不可用')
      }
      const parsed = remoteCreditBalancesSchema.safeParse(await readRemoteJson(response))
      if (!parsed.success) throw new RemoteAuthError('invalid_response', '积分余额响应无效')
      return parsed.data
    },
    async onlineDevices(session: RemoteSession, page: number) {
      const send = bindRemoteSession(request)(session)
      if (!send) throw new RemoteAuthError('invalid_request', '远程会话格式无效')
      const response = await send('/api/v1/auth/online-devices?page=' + page, { signal: AbortSignal.timeout(5_000) })
      if (!response.ok) {
        await response.body?.cancel()
        throw new RemoteAuthError('unavailable', '在线设备暂不可用')
      }
      const parsed = onlineDevicesSchema.safeParse(await readRemoteJson(response))
      if (!parsed.success) throw new RemoteAuthError('invalid_response', '在线设备响应无效')
      return parsed.data
    },
    discover,
    async sendRegistrationCode(server: string, email: string): Promise<null> {
      const origin = remoteServerOrigin(server)
      if ((await discover(origin)).registration !== 'email-code')
        throw new RemoteAuthError('unsupported', '服务器未启用邮箱验证码注册')
      await json(origin, 'registration-code', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      return null
    },
    async register(input: RemoteRegistrationInput & { server: string }): Promise<null> {
      const parsed = remoteRegistrationInputSchema.safeParse(input)
      if (!parsed.success || !parsed.data.server) throw new RemoteAuthError('invalid_request', '注册信息格式无效')
      const { server, ...fields } = parsed.data
      const origin = remoteServerOrigin(server)
      const { registration } = await discover(origin)
      if (registration === 'closed') throw new RemoteAuthError('unsupported', '服务器未开放注册')
      if (registration === 'email-code' && !fields.verificationCode)
        throw new RemoteAuthError('verification_failed', '请填写邮箱验证码')
      const result = await json(origin, 'register', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'bearer' },
        body: JSON.stringify(fields),
      })
      if (!remoteUserSchema.safeParse(result).success)
        throw new RemoteAuthError('invalid_response', '服务器未返回有效的注册结果')
      return null
    },
    async login(input: RemoteLoginInput & { server: string }, deviceId?: string): Promise<{ session: RemoteSession; user: RemoteUser }> {
      const parsed = remoteLoginInputSchema.safeParse(input)
      if (!parsed.success || !parsed.data.server) throw new RemoteAuthError('invalid_request', '请填写服务器地址、账号和密码')
      const { username, password, server } = parsed.data
      if (!deviceId) throw new RemoteAuthError('invalid_request', '缺少本机设备标识')
      const origin = remoteServerOrigin(server)
      const capabilities = await discover(origin)
      const body = await json(origin, 'login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Auth-Transport': 'bearer', 'X-Device-ID': deviceId },
        body: JSON.stringify({ username, password }),
      })
      const result = remoteLoginResponseSchema.safeParse(body)
      if (!result.success || !result.data.access_token)
        throw new RemoteAuthError('invalid_response', '服务器未返回可用的登录会话')
      const { projects, workspace, contacts, taskNotices, preferences, memory } = capabilities.sync
      const session: RemoteSession = {
        provider: capabilities.profile, origin, accountId: result.data.user.id, token: result.data.access_token,
        projectSync: projects, workspaceSync: workspace, contactSync: contacts, taskNoticeSync: taskNotices, preferenceSync: preferences, memorySync: memory,
      }
      const user = await restore(session)
      return { session, user }
    },
    async memorySyncSetting(session: RemoteSession, enabled?: boolean): Promise<boolean> {
      const send = bindRemoteSession(request)(session)
      if (session.provider !== 'self-hosted' || !session.memorySync || !send)
        throw new RemoteAuthError('invalid_request', '该服务器未提供记忆同步')
      const response = await send('/api/v1/sync/memory/settings', {
        signal: AbortSignal.timeout(8000),
        ...(enabled === undefined ? {} : {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled }),
        }),
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new RemoteAuthError('unavailable', '无法访问记忆同步设置')
      }
      const body = await readRemoteJson(response, 4096) as { enabled?: unknown } | null
      if (typeof body?.enabled !== 'boolean')
        throw new RemoteAuthError('invalid_response', '记忆同步设置响应无效')
      return body.enabled
    },
    async updateProfile(session: RemoteSession, patch: { displayName?: string | null; emailSubscribed?: boolean }): Promise<RemoteUser> {
      if (!bindRemoteSession(request)(session))
        throw new RemoteAuthError('invalid_request', '远程会话格式无效')
      const body = await json(session.origin, session.provider === 'managed' ? 'me' : 'users/me', {
        method: 'PATCH', headers: { Authorization: 'Bearer ' + session.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
      const user = remoteUserSchema.safeParse(body)
      if (!user.success || user.data.id !== session.accountId || !user.data.isActive)
        throw new RemoteAuthError('invalid_response', '服务器返回了无效的账号资料')
      return user.data
    },
    async managedProjects(session: RemoteSession) {
      const send = bindRemoteSession(request)(session)
      if (!send || session.provider !== 'managed') throw new RemoteAuthError('invalid_request', '需要托管服务会话')
      const projects = new Map<string, { id: string; name: string; summary: string | null }>()
      let cursor = '0'
      for (let page = 0; page < 100; page++) {
        const response = await send('/api/v1/sync/projects/pull?limit=20&cursor=' + encodeURIComponent(cursor), {
          signal: AbortSignal.timeout(12_000),
        })
        if (!response.ok) {
          await response.body?.cancel()
          throw new RemoteAuthError('unavailable', '云端项目暂不可用')
        }
        const body = await readRemoteJson(response, 4 * 1024 * 1024) as { changes?: unknown; next_cursor?: unknown; has_more?: unknown } | null
        if (!body || !Array.isArray(body.changes) || typeof body.has_more !== 'boolean')
          throw new RemoteAuthError('invalid_response', '云端项目响应无效')
        for (const change of body.changes) {
          if (typeof change?.sync_id !== 'string') throw new RemoteAuthError('invalid_response', '云端项目标识无效')
          if (change.operation === 'delete') projects.delete(change.sync_id)
          else if (change.operation === 'upsert' && typeof change.data?.name === 'string') {
            projects.set(change.sync_id, {
              id: change.sync_id, name: change.data.name,
              summary: typeof change.data.summary === 'string' ? change.data.summary : null,
            })
          } else throw new RemoteAuthError('invalid_response', '云端项目数据无效')
        }
        if (!body.has_more) return [...projects.values()]
        if (typeof body.next_cursor !== 'string' || !/^\d{1,19}$/.test(body.next_cursor) ||
          BigInt(body.next_cursor) <= BigInt(cursor)) throw new RemoteAuthError('invalid_response', '云端项目游标无效')
        cursor = body.next_cursor
      }
      throw new RemoteAuthError('unavailable', '云端项目超过当前读取范围')
    },
    async recordDesktopActivity(session: RemoteSession) {
      if (session.provider !== 'managed') return
      const send = bindRemoteSession(request)(session)
      if (!send) return
      const response = await send('/api/v1/auth/desktop-activity', {
        method: 'POST', signal: AbortSignal.timeout(3000),
      })
      await response.body?.cancel()
    },
    async changePassword(session: RemoteSession, currentPassword: string, newPassword: string) {
      const send = bindRemoteSession(request)(session)
      if (!send) throw new RemoteAuthError('invalid_request', '远程会话格式无效')
      const response = await send('/api/v1/auth/password/change', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }), signal: AbortSignal.timeout(12_000),
      }).catch(() => { throw new RemoteAuthError('unavailable', '暂时无法确认密码是否修改成功') })
      void response.body?.cancel().catch(() => {})
      if (response.status === 204) return
      if (response.status === 400) throw new RemoteAuthError('invalid_credentials', '当前密码错误或新密码不符合要求')
      if (response.status === 401 || response.status === 403) throw new RemoteAuthError('session_expired', '远程会话已失效，请重新登录')
      if (response.status === 422) throw new RemoteAuthError('invalid_request', '密码不符合服务器要求')
      throw new RemoteAuthError('unavailable', '服务器未确认密码修改，请稍后检查账号状态')
    },
    async deleteAccount(session: RemoteSession, password: string) {
      const input = remoteAccountDeleteSchema.safeParse({ action: 'delete-account', origin: session.origin, accountId: session.accountId, password })
      const send = bindRemoteSession(request)(session)
      if (!input.success || !send) throw new RemoteAuthError('invalid_request', '账号或密码格式无效')
      const response = await send('/api/v1/auth/me', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.data.password }), signal: AbortSignal.timeout(12_000),
      }).catch(() => { throw new RemoteAuthError('unavailable', '暂时无法确认注销结果，请检查账号状态') })
      void response.body?.cancel().catch(() => {})
      if (response.status === 204) return
      if (response.status === 400) throw new RemoteAuthError('invalid_credentials', '当前密码错误或服务器拒绝注销')
      if (response.status === 401 || response.status === 403) throw new RemoteAuthError('session_expired', '远程会话已失效，请重新登录')
      throw new RemoteAuthError('unavailable', '服务器未确认注销，请检查账号状态')
    },
    async logout(session: RemoteSession) {
      const send = bindRemoteSession(request)(session)
      if (!send) throw new RemoteAuthError('invalid_request', '远程会话格式无效')
      const response = await send('/api/v1/auth/logout', { method: 'POST', signal: AbortSignal.timeout(12_000) })
      await response.body?.cancel()
      if (!response.ok && response.status !== 401) throw new RemoteAuthError('unavailable', '无法撤销远程会话，请重试')
    },
    restore,
  }
}

export function bindRemoteSession(request: typeof fetch = fetch) {
  return (session: RemoteSession) => {
    const parsed = remoteSessionSchema.safeParse(session)
    if (!parsed.success || remoteServerOrigin(parsed.data.origin) !== parsed.data.origin) return null
    const { origin, token } = parsed.data
    return (path: string, init: RequestInit) => {
      const url = new URL(path, origin)
      if (url.origin !== origin) throw new RemoteAuthError('invalid_request', '远程请求地址无效')
      const headers = new Headers(init.headers)
      headers.set('Authorization', 'Bearer ' + token)
      return request(url, { ...init, headers, credentials: 'omit', redirect: 'error' })
    }
  }
}
