import { bindRemoteSession } from '@gugu/auth/client'
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { createRemoteByokClient as createRemoteByokClientWithTransport } from '@gugu/core/byok/client'
import { createRemoteAuthClient, RemoteAuthError } from '@gugu/auth/client'
import type { RemoteSession, RemoteUser } from '@gugu/auth/contracts'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import { createDesktopTrack } from '../src/main/auth/track.js'
import { createRemoteSessionStore } from '../src/main/auth/store.js'
import { createRemoteAccountHandlers } from '../src/main/auth/session.js'
import { getDesktopDeviceId } from '../src/main/auth/device-id.js'

const createRemoteByokClient = (request: typeof fetch) => createRemoteByokClientWithTransport(bindRemoteSession(request))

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

it('桌面并发初始化返回同一个安装 ID，并用该 ID 标记远程登录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-device-id-'))
  dirs.push(dir)
  const getDeviceId = () => getDesktopDeviceId(dir)
  const ids = await Promise.all([getDeviceId(), getDeviceId(), getDeviceId()])
  expect(new Set(ids).size).toBe(1)
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/)
  expect((await readFile(join(dir, 'device-id'), 'utf8')).trim()).toBe(ids[0])

  const client = createRemoteAuthClient(async (url, init) => {
    if (String(url).endsWith('/login')) {
      expect(new Headers(init?.headers).get('X-Device-ID')).toBe(ids[0])
      return Response.json({ access_token: session.token, token_type: 'bearer', user })
    }
    return Response.json(user)
  })
  const handlers = createRemoteAccountHandlers(createRemoteSessionStore(dir, encryption()), client, undefined, getDeviceId)
  const input = { provider: 'self-hosted', server: session.origin, username: user.username, password: 'synthetic-password' }
  await expect(handlers[DESKTOP_CHANNELS.remoteLogin](input)).resolves.toMatchObject({ state: 'connected' })
  await handlers[DESKTOP_CHANNELS.remoteLogout]()
  await expect(handlers[DESKTOP_CHANNELS.onlineDevices](1)).resolves.toMatchObject({
    localDevice: { device_id: ids[0] },
  })
  await expect(getDeviceId()).resolves.toBe(ids[0])
})

it('远程账号通过加密记录跨重启恢复，断网保留记录，到期及本机退出清除记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-account-'))
  dirs.push(dir)
  const crypto = encryption()
  const input = { provider: 'self-hosted', server: session.origin, username: user.username, password: 'synthetic-password' }
  let mode: 'connected' | 'offline' | 'expired' = 'connected'
  const client = {
    login: async () => ({ session, user }),
    async restore(saved: RemoteSession) {
      expect(saved).toEqual(session)
      if (mode === 'offline') throw new RemoteAuthError('unavailable', '合成网络故障')
      if (mode === 'expired') throw new RemoteAuthError('session_expired', '合成撤销')
      return user
    },
  }
  const first = createRemoteAccountHandlers(createRemoteSessionStore(dir, crypto), client)
  expect(await first[DESKTOP_CHANNELS.remoteLogin](input)).toEqual({ state: 'connected', origin: session.origin, user })
  const file = join(dir, 'remote-session')
  const encrypted = await readFile(file)
  expect(encrypted.includes(Buffer.from(session.token))).toBe(false)
  expect(encrypted.includes(Buffer.from(input.password))).toBe(false)

  const next = createRemoteAccountHandlers(createRemoteSessionStore(dir, crypto), client)
  expect(await next[DESKTOP_CHANNELS.remoteAccount]()).toMatchObject({ state: 'connected' })
  mode = 'offline'
  expect(await next[DESKTOP_CHANNELS.remoteAccount]()).toEqual({ state: 'offline', origin: session.origin })
  expect(await readFile(file)).toEqual(encrypted)
  mode = 'expired'
  expect(await next[DESKTOP_CHANNELS.remoteAccount]()).toEqual({ state: 'expired', origin: session.origin })
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
  await next[DESKTOP_CHANNELS.remoteLogin](input)
  expect(await next[DESKTOP_CHANNELS.remoteLogout]()).toEqual({ state: 'signed-out' })
  await expect(readFile(file)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('客户端隔离服务器来源，拒绝跨站跳转和无加密的远程地址', async () => {
  const calls: { url: URL; authorization: string | null; redirect?: RequestRedirect }[] = []
  const client = createRemoteAuthClient(async (input, init) => {
    const url = new URL(String(input))
    calls.push({ url, authorization: new Headers(init?.headers).get('authorization'), redirect: init?.redirect })
    if (url.pathname.endsWith('/login')) return Response.json({ access_token: session.token, token_type: 'bearer', user })
    if (url.pathname.endsWith('/sync/capabilities')) return Response.json({ memory: 1 })
    return Response.json(user)
  })
  const input = { provider: 'self-hosted' as const, server: session.origin, username: '示例', password: 'synthetic-password' }
  await expect(client.login({ ...input, server: 'http://gugu.example.test' })).rejects.toMatchObject({ code: 'invalid_request' })
  await expect(client.login({ ...input, provider: 'official-saas' })).rejects.toMatchObject({ code: 'invalid_request' })
  expect(calls).toHaveLength(0)
  const login = await client.login(input, randomUUID())
  expect(login.session.memorySync).toBe(true)
  expect(calls.map(call => [call.url.origin, call.authorization, call.redirect])).toEqual([
    [session.origin, null, 'error'],
    [session.origin, 'Bearer ' + session.token, 'error'],
    [session.origin, 'Bearer ' + session.token, 'error'],
  ])
  expect(calls.at(-1)?.url.pathname).toBe('/api/v1/sync/capabilities')
  const redirected = createRemoteAuthClient(async () => Response.redirect('https://other.example.test'))
  await expect(redirected.login(input)).rejects.toMatchObject({ code: 'unavailable' })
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
  const original = { ...session, provider: 'official-saas' as const }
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

it('桌面统计默认关闭，撤回授权后停止两类上传并清除离线事件', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-track-consent-'))
  dirs.push(directory)
  const secureStorage = encryption()
  const sessions = createRemoteSessionStore(directory, secureStorage)
  await sessions.write({ ...session, provider: 'official-saas' })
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

it('项目同步仅接收当前 SaaS 账号的授权操作，退出后停止后台同步', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gugu-remote-project-sync-'))
  dirs.push(dir)
  const store = createRemoteSessionStore(dir, encryption())
  const current = { ...session, provider: 'official-saas' as const }
  await store.write(current)
  const client = createRemoteAuthClient(async url =>
    String(url).endsWith('/me') ? Response.json(user) : new Response(null, { status: 204 }))
  const sync = vi.fn(async () => ({ bound: true, workspace: { bound: true } }))
  const taskNotices = {
    enabled: vi.fn(async () => false),
    configure: vi.fn(async (_session, enabled: boolean) => enabled),
    rebind: vi.fn(async () => undefined),
    push: vi.fn(async () => {}),
  }
  let background: (() => Promise<unknown>) | undefined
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
  await background?.()
  expect(sync).toHaveBeenCalledTimes(3)
  await handlers[DESKTOP_CHANNELS.remoteLogout]()
  expect(taskNotices.configure).toHaveBeenLastCalledWith(current, false)
  await background?.()
  expect(sync).toHaveBeenCalledTimes(3)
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
  const sync = vi.fn(async () => ({ bound: false }))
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
  expect(sync.mock.calls).toEqual([[current, undefined]])
})
