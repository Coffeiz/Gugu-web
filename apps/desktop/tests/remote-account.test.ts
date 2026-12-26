import type { SyncWake } from '../src/main/modules/auth/project-sync.js'
import { bindRemoteSession } from '@gugu/auth/client'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createRemoteByokClient as createRemoteByokClientWithTransport } from '@gugu/core/byok/client'
import { createRemoteAuthClient, RemoteAuthError } from '@gugu/auth/client'
import type { RemoteSession, RemoteUser } from '@gugu/auth/contracts'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { createDesktopTrack } from '../src/main/modules/auth/track.js'
import { createEncryptedDesktopStore, createRemoteSessionStore, readEncryptedStoreOrReset } from '../src/main/modules/auth/store.js'
import { createRemoteAccountHandlers } from '../src/main/modules/auth/session.js'
import { createDesktopPreferenceSync } from '../src/main/modules/auth/preference-sync.js'
import { getDesktopDeviceId } from '../src/main/modules/auth/device-id.js'

const createRemoteByokClient = (request: typeof fetch) => createRemoteByokClientWithTransport(bindRemoteSession(request))

it('将同步的通用设置写回当前工作区，供下次启动直接读取', async () => {
  const readLocal = vi.fn(async () => ({ defaultView: 'projects' as const, locale: 'zh-CN' as const }))
  const mirrorLocal = vi.fn(async () => {})
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json({
    defaultView: 'mind', locale: 'zh-CN', theme: 'light',
    palette: 'neutral', calendarWeekStart: 'monday', calendarDoneMode: 'done', timezone: null,
  }))
  const sync = createDesktopPreferenceSync(request, vi.fn(), readLocal, mirrorLocal)
  sync.setSession({ ...session, preferenceSync: true })
  await sync.refresh()
  expect(sync.overlay()).toMatchObject({ defaultView: 'mind' })
  expect(mirrorLocal).toHaveBeenCalledTimes(1)
  expect(mirrorLocal).toHaveBeenCalledWith({
    defaultView: 'mind', palette: 'neutral', calendarWeekStart: 'monday', calendarDoneMode: 'done', timezone: null,
  })
})

const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { force: true, recursive: true }))) })

const user: RemoteUser = {
  id: '9e51a4bf-07e1-4db8-9050-54a8c7356e8d', username: '合成用户', displayName: null,
  email: 'synthetic@example.test', isActive: true, avatarUrl: null, createdAt: '', imChannels: [],
  timezone: null, emailSubscribed: false,
}
const session: RemoteSession = {
  provider: 'self-hosted', origin: 'https://gugu.example.test', accountId: user.id, token: 'synthetic-token',
}

function encryption() {
  const key = randomBytes(32)
  return {
    async isAsyncEncryptionAvailable() { return true },
    async encryptStringAsync(value: string) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, iv)
      const encrypted = Buffer.concat([cipher.update(value), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
    },
    async decryptStringAsync(value: Buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
      decipher.setAuthTag(value.subarray(12, 28))
      return { result: Buffer.concat([decipher.update(value.subarray(28)), decipher.final()]).toString(), shouldReEncrypt: false }
    },
  }
}

it('默认入口读取发布配置，自定义入口使用填写的服务器地址', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-server-target-'))
  dirs.push(dir)
  const request = vi.fn<typeof fetch>(async () =>
    Response.json({ version: 1, profile: 'self-hosted', registration: 'closed', sync: {} }))
  const handlers = createRemoteAccountHandlers(createRemoteSessionStore(dir, encryption()), createRemoteAuthClient(request))
  const discover = handlers[DESKTOP_CHANNELS.remoteCapabilities]
  try {
    vi.stubEnv('GUGU_CLOUD_ORIGIN', '')
    await expect(discover({})).rejects.toMatchObject({ code: 'unsupported' })
    expect(request).not.toHaveBeenCalled()
    vi.stubEnv('GUGU_CLOUD_ORIGIN', 'http://default.example.test')
    await expect(discover({})).rejects.toMatchObject({ code: 'invalid_request' })
    // 本机回环的开发服务器允许 HTTP，其余默认服务器仍必须是 HTTPS。
    for (const loopback of ['http://127.0.0.1:9595', 'http://localhost:9595', 'http://[::1]:9595']) {
      vi.stubEnv('GUGU_CLOUD_ORIGIN', loopback)
      await discover({})
    }
    vi.stubEnv('GUGU_CLOUD_ORIGIN', 'https://default.example.test')
    await discover({})
    await discover({ server: 'https://custom.example.test' })
    expect(request.mock.calls.map(([url]) => new URL(String(url)).origin)).toEqual([
      'http://127.0.0.1:9595', 'http://localhost:9595', 'http://[::1]:9595',
      'https://default.example.test', 'https://custom.example.test',
    ])
  } finally {
    vi.unstubAllEnvs()
  }
})

it('重新打开桌面后记住上一次登录的自定义服务器，失败登录和默认入口不会覆盖它', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remembered-server-'))
  dirs.push(dir)
  const secureStorage = encryption()
  const client = {
    async login(input: { server: string; password: string }) {
      if (input.password === 'incorrect-password') throw new RemoteAuthError('invalid_credentials', '密码错误')
      return { session: { ...session, origin: input.server }, user }
    },
    async logout() {},
  }
  const handlers = () => createRemoteAccountHandlers(createRemoteSessionStore(dir, secureStorage), client)
  const { remoteAccount, remoteLogin, remoteLogout } = DESKTOP_CHANNELS
  const credentials = { username: user.username, password: 'synthetic-password' }
  const custom = 'http://192.0.2.51:9595'
  const first = handlers()
  await expect(first[remoteAccount]()).resolves.toEqual({ state: 'signed-out' })
  await first[remoteLogin]({ ...credentials, server: custom + '/' })
  await first[remoteLogout]()
  const restarted = handlers()
  const signedOut = { state: 'signed-out', lastCustomServer: custom }
  await expect(restarted[remoteAccount]()).resolves.toEqual(signedOut)
  await expect(restarted[remoteLogin]({ ...credentials, server: 'https://other.example.test', password: 'incorrect-password' }))
    .rejects.toMatchObject({ code: 'invalid_credentials' })
  await expect(restarted[remoteAccount]()).resolves.toEqual(signedOut)
  try {
    vi.stubEnv('GUGU_CLOUD_ORIGIN', 'https://default.example.test')
    await restarted[remoteLogin](credentials)
    await expect(restarted[remoteLogout]()).resolves.toEqual(signedOut)
  } finally {
    vi.unstubAllEnvs()
  }
})

it('远程注册发送账号信息，提示重复注册，注册后保留当前工作区', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-register-account-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const select = vi.fn(async () => true)
  const input = { server: session.origin, username: 'SYNTHETIC_1', email: user.email, password: 'synthetic-password' }
  const registerRequest = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
    expect(String(url)).toBe(session.origin + '/api/v1/auth/register')
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error' })
    expect(JSON.parse(String(init?.body))).toEqual({
      username: 'synthetic_1', email: input.email, password: input.password,
    })
    return Response.json({ ...user, username: 'synthetic_1' }, { status: 201 })
  })
  const handlers = createRemoteAccountHandlers(store, createRemoteAuthClient((url, init) => String(url).endsWith('/capabilities')
    ? Promise.resolve(Response.json({ version: 1, profile: 'managed', registration: 'password', sync: {} }))
    : registerRequest(url, init)),
    undefined, undefined, undefined, undefined, undefined, undefined, select)
  await expect(handlers[DESKTOP_CHANNELS.remoteRegister](input)).resolves.toBeNull()
  expect(await store.read()).toBeNull()
  expect(select).not.toHaveBeenCalled()
  registerRequest.mockResolvedValueOnce(Response.json({}, { status: 409 }))
  await expect(handlers[DESKTOP_CHANNELS.remoteRegister](input)).rejects.toMatchObject({ code: 'registration_conflict' })
  await expect(handlers[DESKTOP_CHANNELS.remoteRegister]({ ...input, username: 'has spaces' }))
    .rejects.toMatchObject({ code: 'invalid_request' })
  expect(registerRequest).toHaveBeenCalledTimes(2)
})

it('桌面并发初始化返回同一个安装 ID，并用该 ID 标记远程登录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-device-id-'))
  dirs.push(dir)
  const getDeviceId = () => getDesktopDeviceId(dir)
  const ids = await Promise.all([getDeviceId(), getDeviceId(), getDeviceId()])
  expect(new Set(ids).size).toBe(1)
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect((await readFile(join(dir, 'device-id'), 'utf8')).trim()).toBe(ids[0])

  const client = createRemoteAuthClient(async (url, init) => {
    if (String(url).endsWith('/capabilities')) return Response.json({ version: 1, profile: 'self-hosted', registration: 'email-code', sync: {} })
    if (String(url).endsWith('/login')) {
      expect(new Headers(init?.headers).get('X-Device-ID')).toBe(ids[0])
      return Response.json({ access_token: session.token, token_type: 'bearer', user })
    }
    return Response.json(user)
  })
  const handlers = createRemoteAccountHandlers(createRemoteSessionStore(dir, encryption()), client, undefined, getDeviceId)
  const input = { server: session.origin, username: user.username, password: 'synthetic-password' }
  await expect(handlers[DESKTOP_CHANNELS.remoteLogin](input)).resolves.toMatchObject({ state: 'connected' })
  await handlers[DESKTOP_CHANNELS.remoteLogout]()
  await expect(handlers[DESKTOP_CHANNELS.onlineDevices](1)).resolves.toMatchObject({
    localDevice: { device_id: ids[0] },
  })
  await expect(getDeviceId()).resolves.toBe(ids[0])
})

it('桌面端遇到非法 device-id 文件时并发调用共享同一次原子替换结果', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-device-id-'))
  dirs.push(dir)
  await writeFile(join(dir, 'device-id'), 'invalid-device-id\n', 'utf8')
  const ids = await Promise.all([getDesktopDeviceId(dir), getDesktopDeviceId(dir), getDesktopDeviceId(dir)])
  expect(new Set(ids).size).toBe(1)
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect((await readFile(join(dir, 'device-id'), 'utf8')).trim()).toBe(ids[0])
  await expect(getDesktopDeviceId(dir)).resolves.toBe(ids[0])
})

it('远程账号通过加密记录跨重启恢复，断网保留记录，到期及本机退出清除记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-account-'))
  dirs.push(dir)
  const crypto = encryption()
  const input = { server: session.origin, username: user.username, password: 'synthetic-password' }
  let mode: 'connected' | 'offline' | 'expired' = 'connected'
  const client = {
    login: async () => ({ session, user }),
    logout: async () => {},
    async restore(saved: RemoteSession) {
      expect(saved).toEqual(session)
      if (mode === 'offline') throw new RemoteAuthError('unavailable', '合成网络故障')
      if (mode === 'expired') throw new RemoteAuthError('session_expired', '合成撤销')
      return user
    },
  }
  const first = createRemoteAccountHandlers(createRemoteSessionStore(dir, crypto), client)
  expect(await first[DESKTOP_CHANNELS.remoteLogin](input)).toEqual({ state: 'connected', origin: session.origin, user })
  const file = join(dir, 'remote-session-v2')
  const encrypted = await readFile(file)
  expect(encrypted.includes(Buffer.from(session.token))).toBe(false)
  expect(encrypted.includes(Buffer.from(input.password))).toBe(false)

  const next = createRemoteAccountHandlers(createRemoteSessionStore(dir, crypto), client)
  mode = 'offline'
  expect(await next[DESKTOP_CHANNELS.remoteAccount]({ action: 'cached-profile' })).toMatchObject({
    state: 'connected', user: { id: user.id, username: user.username },
  })
  expect(await next[DESKTOP_CHANNELS.remoteAccount]()).toEqual({ state: 'offline', origin: session.origin })
  expect(await readFile(file)).toEqual(encrypted)
  const store = createRemoteSessionStore(dir, crypto)
  await store.write({ ...session, origin: 'https://other.example.test' })
  expect(await next[DESKTOP_CHANNELS.remoteAccount]({ action: 'cached-profile' })).toEqual({
    state: 'offline', origin: 'https://other.example.test',
  })
  await store.write(session)
  mode = 'expired'
  expect(await next[DESKTOP_CHANNELS.remoteAccount]()).toEqual({ state: 'expired', origin: session.origin })
  expect(await next[DESKTOP_CHANNELS.remoteAccount]({ action: 'cached-profile' })).toMatchObject({ state: 'signed-out' })
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await next[DESKTOP_CHANNELS.remoteLogin](input)
  expect(await next[DESKTOP_CHANNELS.remoteLogout]()).toEqual({ state: 'signed-out', lastCustomServer: session.origin })
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  const reopened = createRemoteAccountHandlers(createRemoteSessionStore(dir, crypto), client)
  expect(await reopened[DESKTOP_CHANNELS.remoteAccount]({ action: 'remembered-login', server: session.origin + '/' }))
    .toEqual({ state: 'signed-out', rememberedUsername: input.username })
  expect(await reopened[DESKTOP_CHANNELS.remoteAccount]({ action: 'remembered-login', server: 'https://other.example.test' }))
    .toEqual({ state: 'signed-out' })
  expect(await reopened[DESKTOP_CHANNELS.remoteAccount]({ action: 'remembered-login' }))
    .toEqual({ state: 'signed-out' })
})

it('工作区切换优先于旧库的同步绑定，断网退出仍回到本地', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-workspace-login-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const client = createRemoteAuthClient(async url => {
    if (String(url).endsWith('/capabilities')) return Response.json({ version: 1, profile: 'self-hosted', registration: 'email-code', sync: {} })
    if (String(url).endsWith('/login'))
      return Response.json({ access_token: session.token, token_type: 'bearer', user })
    if (String(url).endsWith('/me')) return Response.json(user)
    throw new Error('离线')
  })
  const projectSync = vi.fn()
  const taskNotices = {
    enabled: vi.fn(), configure: vi.fn(), rebind: vi.fn(), push: vi.fn(),
  }
  const select = vi.fn(async (next: RemoteSession | null) => {
    if (next) {
      expect(await store.read()).toBeNull()
      await store.write(next)
    } else await store.clear()
    return true
  })
  const handlers = createRemoteAccountHandlers(store, client, undefined, async () => randomUUID(), projectSync, undefined, taskNotices, undefined, select)
  await expect(handlers[DESKTOP_CHANNELS.remoteLogin]({
    server: session.origin, username: user.username, password: 'synthetic-password',
  })).resolves.toMatchObject({ state: 'connected', workspaceChanged: true })
  expect(select).toHaveBeenCalledWith(expect.objectContaining({ origin: session.origin, accountId: user.id }))
  expect(projectSync).not.toHaveBeenCalled()
  expect(taskNotices.rebind).not.toHaveBeenCalled()
  await expect(handlers[DESKTOP_CHANNELS.remoteLogout]()).resolves.toMatchObject({ state: 'signed-out', workspaceChanged: true })
  expect(select).toHaveBeenLastCalledWith(null)
  expect(taskNotices.configure).not.toHaveBeenCalled()
  expect(await store.read()).toBeNull()
})

it('自定义 HTTP 服务器可登录，客户端仍隔离服务器来源并拒绝跳转', async () => {
  const calls: { url: URL; authorization: string | null; redirect?: RequestRedirect }[] = []
  const client = createRemoteAuthClient(async (input, init) => {
    const url = new URL(String(input))
    calls.push({ url, authorization: new Headers(init?.headers).get('authorization'), redirect: init?.redirect })
    if (url.pathname.endsWith('/login')) return Response.json({ access_token: session.token, token_type: 'bearer', user })
    if (url.pathname.endsWith('/auth/capabilities')) return Response.json({ version: 1, profile: 'self-hosted', registration: 'email-code', sync: { memory: true } })
    return Response.json(user)
  })
  const origin = 'http://192.0.2.51:9595'
  const input = { server: origin, username: '示例', password: 'synthetic-password' }
  await expect(client.login({ ...input, server: 'ftp://gugu.example.test' }, randomUUID())).rejects.toMatchObject({ code: 'invalid_request' })
  await expect(client.login({ ...input, server: 'http://user@192.0.2.51:9595' }, randomUUID())).rejects.toMatchObject({ code: 'invalid_request' })
  await expect(client.login({ ...input, provider: 'managed' })).rejects.toMatchObject({ code: 'invalid_request' })
  expect(calls).toHaveLength(0)
  const login = await client.login(input, randomUUID())
  expect(login.session).toMatchObject({ origin, memorySync: true })
  expect(calls.map(call => [call.url.origin, call.authorization, call.redirect])).toEqual([
    [origin, null, 'error'],
    [origin, null, 'error'],
    [origin, 'Bearer ' + session.token, 'error'],
  ])
  expect(calls[0]?.url.pathname).toBe('/api/v1/auth/capabilities')
  await expect(client.restore(login.session)).resolves.toEqual(user)
  const redirected = createRemoteAuthClient(async () => Response.redirect('https://other.example.test'))
  await expect(redirected.login(input, randomUUID())).rejects.toMatchObject({ code: 'unavailable' })
})

it('远程 BYOK 拒绝从旧账号页面提交操作', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-byok-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const calls: RemoteSession[] = []
  const handlers = createRemoteAccountHandlers(store, undefined, async current => {
    calls.push(current)
    return { enabled: true, status: 'ready', items: [] }
  })
  const target = { origin: session.origin, accountId: session.accountId }
  await store.write(session)
  await expect(handlers[DESKTOP_CHANNELS.remoteByok](target, { action: 'list' })).resolves.toMatchObject({ items: [] })
  await store.write({ ...session, origin: 'https://other.example.test' })
  await expect(handlers[DESKTOP_CHANNELS.remoteByok](target, {
    action: 'delete', id: 1,
  })).rejects.toMatchObject({ code: 'session_changed' })
  expect(calls).toEqual([session])
})

it('专项能力用远程账号的当前凭据，草稿测试不创建凭据', async () => {
  const requests: { path: string; method?: string }[] = []
  const draft = { provider: 'tavily', capability: 'deep_research' as const, value: 'synthetic-key',
    api_format: '', base_url: '', model: '' }
  const byok = createRemoteByokClient(async (url, options) => {
    const path = new URL(String(url)).pathname
    requests.push({ path, method: options?.method })
    expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer ' + session.token)
    expect(options?.redirect).toBe('error')
    const { value: _secret, ...summary } = draft
    return Response.json(path.endsWith('/test-preview') ? { ok: true } : {
      ...summary, id: 1, enabled: true, has_value: true,
    })
  })
  await expect(byok(session, { action: 'test-preview', input: draft })).resolves.toEqual({ ok: true })
  await expect(byok(session, { action: 'create', makeDefault: true, input: draft }))
    .resolves.toMatchObject({ id: 1, enabled: true })
  expect(requests).toEqual([
    { path: '/api/v1/byok/test-preview', method: 'POST' },
    { path: '/api/v1/byok', method: 'POST' },
  ])
})

it('功能使用事件离线重启后只随原服务器和账号补传，且不发送业务字段', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-feature-usage-'))
  dirs.push(directory)
  const secureStorage = encryption()
  const sessions = createRemoteSessionStore(directory, secureStorage)
  const original = { ...session, provider: 'managed' as const }
  await sessions.write(original)
  const eventId = randomUUID()
  const offline = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
  let usage = createDesktopTrack(directory, secureStorage, sessions, offline, true)
  try {
    await usage.capture('mind.notes.update', { id: 10, fields: { contentMd: '仅本地保存的正文' } }, eventId)!()
    await usage.capture('mind.notes.update', { id: 10 }, randomUUID())!()
    await vi.waitFor(() => expect(offline).toHaveBeenCalled())
    usage.stop()

    const online = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
    await sessions.write({ ...original, accountId: randomUUID(), token: 'second-account' })
    usage = createDesktopTrack(directory, secureStorage, sessions, online, true)
    const secondEventId = randomUUID()
    await usage.capture('calendar.create', {}, secondEventId)!()
    await vi.waitFor(() => expect(online).toHaveBeenCalledTimes(1))
    const second = online.mock.calls[0]!
    expect(JSON.parse(String(second[1]?.body)).events).toEqual([
      { eventId: secondEventId, feature: 'calendar', operation: 'create', occurredAt: expect.any(String) },
    ])
    usage.stop()

    await sessions.write({ ...original, token: 'renewed-original' })
    usage = createDesktopTrack(directory, secureStorage, sessions, online, true)
    await vi.waitFor(() => expect(online).toHaveBeenCalledTimes(2))
    const first = online.mock.calls[1]!
    expect(new Headers(first[1]?.headers).get('Authorization')).toBe('Bearer renewed-original')
    expect(JSON.parse(String(first[1]?.body)).events).toEqual([
      { eventId, feature: 'note', operation: 'update', occurredAt: expect.any(String) },
    ])
  } finally {
    usage.stop()
  }
})

it('桌面统计关闭时不上传，撤回授权后停止两类上传并清除离线事件', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-track-consent-'))
  dirs.push(directory)
  const secureStorage = encryption()
  const sessions = createRemoteSessionStore(directory, secureStorage)
  await sessions.write({ ...session, provider: 'managed' })
  const offline = vi.fn<typeof fetch>(async () => new Response(null, { status: 503 }))
  const track = createDesktopTrack(directory, secureStorage, sessions, offline)
  const loadUsage = vi.fn(async () => true)

  try {
    expect(track.capture('calendar.create', {}, randomUUID())).toBeUndefined()
    await track.uploadAiActivity(loadUsage)
    expect(loadUsage).not.toHaveBeenCalled()

    track.setEnabled(true)
    const queued = track.capture('calendar.create', {}, randomUUID())!
    await queued()
    await track.uploadAiActivity(loadUsage)
    await vi.waitFor(() => expect(offline).toHaveBeenCalledTimes(2))
    const aiRequest = offline.mock.calls.find(([url]) => String(url).endsWith('/desktop-ai-activity'))
    expect(aiRequest?.[1]?.method).toBe('POST')
    expect(aiRequest?.[1]?.body).toBeUndefined()

    const pendingCapture = track.capture('calendar.create', {}, randomUUID())!
    track.setEnabled(false)
    await pendingCapture()
    await track.uploadAiActivity(loadUsage)
    expect(loadUsage).toHaveBeenCalledTimes(1)
    expect(offline.mock.calls.every(([, options]) => options?.signal?.aborted)).toBe(true)

    track.setEnabled(true)
    await track.capture('calendar.create', {}, randomUUID())!()
    await vi.waitFor(() => expect(offline).toHaveBeenCalledTimes(3))
    const events = JSON.parse(String(offline.mock.calls[2]?.[1]?.body)).events
    expect(events).toHaveLength(1)
  } finally {
    track.stop()
  }
})

it('项目同步仅接收当前远程账号的授权操作，退出后停止后台同步', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-project-sync-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, provider: 'managed' as const, projectSync: true as const, workspaceSync: true as const, taskNoticeSync: true as const }
  await store.write(current)
  const client = createRemoteAuthClient(async url =>
    String(url).endsWith('/me') ? Response.json(user) : new Response(null, { status: 204 }))
  const sync = Object.assign(vi.fn(async () => ({ bound: true, workspace: { bound: true } })), {
    background: vi.fn(async () => undefined),
  })
  const taskNotices = {
    enabled: vi.fn(async () => false),
    configure: vi.fn(async (_session, enabled: boolean) => enabled),
    rebind: vi.fn(async () => undefined),
    push: vi.fn(async () => {}),
  }
  let background: ((work: ReadonlySet<SyncWake>) => Promise<unknown>) | undefined
  const handlers = createRemoteAccountHandlers(store, client, undefined, undefined, sync, callback => { background = callback }, taskNotices)
  const target = { origin: current.origin, accountId: current.accountId }
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, action: 'enable-auto' }))
    .resolves.toMatchObject({ projectSync: { bound: true } })
  expect(sync).toHaveBeenLastCalledWith(current, { action: 'enable-auto' })
  expect(taskNotices.configure).not.toHaveBeenCalled()
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, origin: 'https://other.example.test', action: 'enable-auto' }))
    .rejects.toMatchObject({ code: 'session_changed' })
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, action: 'enable-all' }))
    .resolves.toMatchObject({ projectSync: { bound: true }, taskNoticesEnabled: true })
  expect(taskNotices.configure).toHaveBeenCalledWith(current, true)
  await background?.(new Set(['catch-up']))
  expect(sync.background).toHaveBeenCalledTimes(1)
  await handlers[DESKTOP_CHANNELS.remoteLogout]()
  expect(taskNotices.configure).toHaveBeenLastCalledWith(current, false)
  await background?.(new Set(['catch-up']))
  expect(sync.background).toHaveBeenCalledTimes(1)
})

it('同步设置可先读取当前账号的本机状态，再独立校验远程会话', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-cached-sync-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, provider: 'managed' as const, projectSync: true as const, workspaceSync: true as const }
  await store.write(current)
  await store.rememberProfile(current, user)
  const pending = Promise.withResolvers<RemoteUser>()
  const client = { ...createRemoteAuthClient(), restore: vi.fn(() => pending.promise) }
  const sync = Object.assign(vi.fn(), {
    status: vi.fn(async () => ({ bound: true, automatic: true, workspace: { bound: true } })),
  })
  const handlers = createRemoteAccountHandlers(store, client, undefined, undefined, sync)
  const remote = handlers[DESKTOP_CHANNELS.remoteAccount]()
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ action: 'cached-sync-status' })).resolves.toMatchObject({
    state: 'connected', provider: 'managed', projectSync: { bound: true, automatic: true },
  })
  expect(client.restore).toHaveBeenCalledTimes(1)
  expect(sync).not.toHaveBeenCalled()
  pending.resolve(user)
  await expect(remote).resolves.toMatchObject({ state: 'connected' })
  await store.write({ ...current, origin: 'https://other.example.test' })
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ action: 'cached-sync-status' })).resolves.toMatchObject({ state: 'offline' })
})

it('记忆授权只修改当前 WebHost 设备，不启用工作区数据同步', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-memory-permission-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, projectSync: true as const, memorySync: true as const }
  await store.write(current)
  let enabled = false
  const configure = vi.fn()
  const client = createRemoteAuthClient(async (url, init) => {
    if (String(url).endsWith('/me')) return Response.json(user)
    expect(String(url)).toBe(session.origin + '/api/v1/sync/memory/settings')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + session.token)
    if (init?.method === 'PATCH') {
      enabled = JSON.parse(String(init.body)).enabled
      configure(enabled)
    }
    return Response.json({ enabled })
  })
  const sync = Object.assign(vi.fn(), { status: vi.fn(async () => ({ bound: false })) })
  const handlers = createRemoteAccountHandlers(store, client, undefined, undefined, sync)
  const target = { action: 'set-memory-sync', origin: current.origin, accountId: current.accountId }
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]())
    .resolves.toMatchObject({ memorySyncEnabled: false, projectSync: { bound: false } })
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, origin: 'https://other.example.test', enabled: true }))
    .rejects.toMatchObject({ code: 'session_changed' })
  expect(configure).not.toHaveBeenCalled()
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, enabled: true }))
    .resolves.toMatchObject({ memorySyncEnabled: true })
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...target, enabled: false }))
    .resolves.toMatchObject({ memorySyncEnabled: false })
  expect(configure.mock.calls).toEqual([[true], [false]])
  expect(sync.status).toHaveBeenCalledExactlyOnceWith(current)
  expect(sync).not.toHaveBeenCalled()
})

it('后台同步与远端检查挂起时仍可退出，过期的检查结果无法清除新会话', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-offline-sign-out-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, projectSync: true as const }
  await store.write(current)
  const restore = Promise.withResolvers<RemoteUser>()
  const sync = Object.assign(vi.fn(() => new Promise<never>(() => {})), {
    status: vi.fn(async () => ({ bound: true })),
    background: vi.fn(() => new Promise<never>(() => {})),
  })
  const client = {
    ...createRemoteAuthClient(),
    restore: vi.fn(() => restore.promise),
    onlineDevices: vi.fn(async () => ({ items: [], total: 0, page: 1, page_size: 20 })),
    logout: vi.fn(() => new Promise<never>(() => {})),
  }
  let background: ((work: ReadonlySet<SyncWake>) => Promise<unknown>) | undefined
  const switchWorkspace = vi.fn(async () => { await store.clear(); return true })
  const handlers = createRemoteAccountHandlers(store, client, undefined, undefined,
    sync, operation => { background = operation }, undefined, undefined, switchWorkspace)
  const work = new Set<SyncWake>(['catch-up'])
  void background?.(work)
  const status = handlers[DESKTOP_CHANNELS.remoteAccount]()
  await vi.waitFor(() => {
    expect(client.restore).toHaveBeenCalledWith(current)
    expect(sync.background).toHaveBeenCalledWith(current, work, expect.any(Function))
  })
  await expect(handlers[DESKTOP_CHANNELS.onlineDevices](1)).resolves.toMatchObject({ items: [] })
  await expect(handlers[DESKTOP_CHANNELS.remoteLogout]()).resolves.toEqual({ state: 'signed-out', workspaceChanged: true })
  expect(client.logout).toHaveBeenCalledWith(current)
  expect(await store.read()).toBeNull()

  const next = { ...current, token: 'replacement-token' }
  await store.write(next)
  restore.reject(new RemoteAuthError('session_expired', '合成过期响应'))
  await expect(status).resolves.toMatchObject({ state: 'signed-out' })
  expect(await store.read()).toEqual(next)
  expect(switchWorkspace).toHaveBeenCalledExactlyOnceWith(null)
})

it.each(['managed', 'self-hosted'] as const)('注销 %s 账号用当前会话和密码校验，成功后切回本地', async provider => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-delete-account-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, provider }
  await store.write(current)
  let status = 400
  const fetchAccount = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toBe(session.origin + '/api/v1/auth/me')
    expect(init?.method).toBe('DELETE')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + session.token)
    expect(JSON.parse(String(init?.body))).toEqual({ password: 'synthetic-current-password' })
    return new Response(null, { status })
  })
  const switchWorkspace = vi.fn(async () => { await store.clear(); return true })
  const release = vi.fn()
  const hold = vi.fn(() => release)
  const handlers = createRemoteAccountHandlers(store, createRemoteAuthClient(fetchAccount),
    undefined, undefined, undefined, undefined, undefined, undefined, switchWorkspace, hold)
  const input = { action: 'delete-account', origin: current.origin, accountId: current.accountId, password: 'synthetic-current-password' }
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...input, origin: 'https://another.example.test' }))
    .rejects.toMatchObject({ code: 'session_changed' })
  expect(fetchAccount).not.toHaveBeenCalled()
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount](input)).rejects.toMatchObject({ code: 'invalid_credentials' })
  expect(await store.read()).toEqual(current)
  expect(switchWorkspace).not.toHaveBeenCalled()
  expect(release).toHaveBeenCalledTimes(1)
  status = 204
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount](input)).resolves.toEqual({ state: 'signed-out', workspaceChanged: true })
  expect(switchWorkspace).toHaveBeenCalledExactlyOnceWith(null, { removePreviousDatabase: true })
  expect(await store.read()).toBeNull()
  expect(release).toHaveBeenCalledTimes(2)
})

it.each(['managed', 'self-hosted'] as const)('修改 %s 账号密码后退出，保留本地工作区数据库', async provider => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-change-password-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, provider }
  await store.write(current)
  let status = 400
  const request = vi.fn<typeof fetch>(async (url, init) => {
    expect(String(url)).toBe(session.origin + '/api/v1/auth/password/change')
    expect(init?.method).toBe('POST')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + session.token)
    expect(JSON.parse(String(init?.body))).toEqual({ currentPassword: 'synthetic-current', newPassword: 'synthetic-new' })
    return new Response(null, { status })
  })
  const switchWorkspace = vi.fn(async () => { await store.clear(); return true })
  const handlers = createRemoteAccountHandlers(store, createRemoteAuthClient(request),
    undefined, undefined, undefined, undefined, undefined, undefined, switchWorkspace)
  const input = { action: 'change-password', origin: current.origin, accountId: current.accountId,
    currentPassword: 'synthetic-current', newPassword: 'synthetic-new' }
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount]({ ...input, accountId: randomUUID() }))
    .rejects.toMatchObject({ code: 'session_changed' })
  expect(request).not.toHaveBeenCalled()
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount](input)).rejects.toMatchObject({ code: 'invalid_credentials' })
  expect(await store.read()).toEqual(current)
  expect(switchWorkspace).not.toHaveBeenCalled()
  status = 204
  await expect(handlers[DESKTOP_CHANNELS.remoteAccount](input)).resolves.toEqual({ state: 'signed-out', workspaceChanged: true })
  expect(switchWorkspace).toHaveBeenCalledExactlyOnceWith(null)
  expect(await store.read()).toBeNull()
})

it.each(['self-hosted', 'managed'] as const)('%s 只允许当前账号刷新和修改自己的资料', async provider => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-profile-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  await store.write({ ...session, provider })
  const writes = vi.spyOn(store, 'rememberProfile')
  const request = vi.fn<typeof fetch>(async () => Response.json({ ...user, displayName: '新昵称' }))
  const account = createRemoteAccountHandlers(store, createRemoteAuthClient(request))[DESKTOP_CHANNELS.remoteAccount]
  const target = { origin: session.origin, accountId: session.accountId }
  const save = { ...target, action: 'save-profile', displayName: ' 新昵称 ' }
  await expect(account({ ...save, origin: 'https://other.example.test' })).rejects.toMatchObject({ code: 'session_changed' })
  await expect(account({ ...save, accountId: randomUUID() })).rejects.toMatchObject({ code: 'session_changed' })
  expect(request).not.toHaveBeenCalled()
  const saved = await account(save)
  expect(saved).toMatchObject({ state: 'connected', user: { displayName: '新昵称' } })
  expect(saved.state === 'connected' && saved.provider === 'managed').toBe(provider === 'managed')
  const [url, init] = request.mock.calls[0]!
  expect(String(url)).toBe(session.origin + (provider === 'managed' ? '/api/v1/auth/me' : '/api/v1/users/me'))
  expect(init).toMatchObject({ method: 'PATCH', body: JSON.stringify({ displayName: '新昵称' }), redirect: 'error' })
  await expect(account({ ...target, action: 'refresh-profile' })).resolves.toEqual(saved)
  await Promise.all(writes.mock.results.map(result => result.value))
  expect(String(request.mock.calls[1]![0])).toBe(session.origin + '/api/v1/auth/me')
})

it('开启统计后本地账号和自建服务器账号均不采集功能操作和 AI 活跃信号', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-track-local-'))
  dirs.push(directory)
  const secureStorage = encryption()
  const sessions = createRemoteSessionStore(directory, secureStorage)
  const request = vi.fn<typeof fetch>()
  const loadUsage = vi.fn(async () => true)
  const track = createDesktopTrack(directory, secureStorage, sessions, request, true)
  try {
    for (const signedIn of [false, true]) {
      if (signedIn) await sessions.write(session)
      await track.capture('calendar.create', {}, randomUUID())!()
      await track.uploadAiActivity(loadUsage)
    }
    expect(loadUsage).not.toHaveBeenCalled()
    expect(request).not.toHaveBeenCalled()
    await expect(readFile(join(directory, 'feature-usage-outbox'))).rejects.toMatchObject({ code: 'ENOENT' })
  } finally {
    track.stop()
  }
})

it('云同步权益失效后清除旧偏好覆盖，并交给本机保存配色', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ palette: 'blue' }))
    .mockResolvedValueOnce(Response.json({ error: { code: 'sync_membership_required' } }, { status: 403 }))
  const sync = createDesktopPreferenceSync(request, vi.fn())
  sync.setSession({ ...session, provider: 'managed', preferenceSync: true })
  await sync.refresh()
  expect(sync.overlay()).toEqual({ palette: 'blue' })
  const patch = { palette: 'neutral', theme: 'light' }
  expect(await sync.save(patch)).toEqual(patch)
  expect(sync.overlay()).toEqual({})
})

it.each(['managed', 'self-hosted'] as const)('%s 普通拒绝访问仍报告偏好同步失败', async provider => {
  const sync = createDesktopPreferenceSync(async () =>
    Response.json({ error: { code: 'forbidden' } }, { status: 403 }), vi.fn())
  sync.setSession({ ...session, provider, preferenceSync: true })
  await expect(sync.save({ palette: 'neutral' })).rejects.toMatchObject({ code: 'preferences_sync_failed' })
})

it('加密存储按 onUnreadable 策略区分主凭据报错与运行态自动重置', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-enc-policy-'))
  dirs.push(dir)
  const enc = encryption()
  const parse = (value: unknown) => value as { token: string }

  // 运行态存储：遇到旧格式或损坏文件时自动备份并返回 null，不抛错。
  await writeFile(join(dir, 'state-cache'), Buffer.from('legacy-safe-storage-bytes'))
  const stateStore = createEncryptedDesktopStore(dir, 'state-cache', enc, parse, { onUnreadable: 'reset' })
  await expect(stateStore.read()).resolves.toBeNull()
  const afterState = await readdir(dir)
  expect(afterState.some(name => name.startsWith('state-cache.') && name.endsWith('.bak'))).toBe(true)
  expect(afterState).not.toContain('state-cache')

  // 主凭据存储：读取时显式报错；通过 readEncryptedStoreOrReset 可备份重置并重新写入。
  await writeFile(join(dir, 'cred-main'), Buffer.from('legacy-safe-storage-bytes'))
  const credStore = createEncryptedDesktopStore(dir, 'cred-main', enc, parse, { onUnreadable: 'throw' })
  await expect(credStore.read()).rejects.toMatchObject({ code: 'credential_store' })
  await expect(readEncryptedStoreOrReset(credStore, { token: '' })).resolves.toEqual({ token: '' })
  await credStore.write({ token: 'new-token' })
  await expect(credStore.read()).resolves.toEqual({ token: 'new-token' })
  const afterCred = await readdir(dir)
  expect(afterCred.some(name => name.startsWith('cred-main.') && name.endsWith('.bak'))).toBe(true)
})
