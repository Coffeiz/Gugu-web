import { createServer } from 'node:http'
import { once } from 'node:events'
import { app, shell } from 'electron'
import { CALENDAR_BACKGROUND_SYNC_INTERVAL_MS, createCalendarSyncCoordinator, createGoogleCalendarOAuth, type GoogleCalendarGrant } from '@gugu/core/calendar'
import type { createLocalDesktopEncryption } from '../../auth/store.js'
import { DesktopError } from '../../../core-host.js'
import type { IpcHost } from '../../../adapters/ipc/types.js'
import { createDesktopEventKitBridge } from './eventkit/bridge.js'

type LocalEncryption = Pick<ReturnType<typeof createLocalDesktopEncryption>, 'isAsyncEncryptionAvailable' | 'encryptStringAsync' | 'decryptStringAsync'>

export function createDesktopCalendarSync(host: IpcHost, env = process.env, publish: () => void = () => {}, encryption: LocalEncryption) {
  const coordinator = createCalendarSyncCoordinator(publish)
  const calendarId = env.GUGU_DESKTOP_GOOGLE_CALENDAR_CLIENT_ID?.trim()
  const calendarSecret = env.GUGU_DESKTOP_GOOGLE_CALENDAR_CLIENT_SECRET?.trim()
  const hasCalendarClient = Boolean(calendarId || calendarSecret)
  const clientId = hasCalendarClient ? calendarId : env.GUGU_GMAIL_OAUTH_CLIENT_ID?.trim()
  const clientSecret = hasCalendarClient ? calendarSecret : env.GUGU_GMAIL_OAUTH_CLIENT_SECRET?.trim()
  const secureStorage = async () => await encryption.isAsyncEncryptionAvailable()
  const enabled = async () => Boolean(clientId && clientSecret && await secureStorage())
  const rpc = <T>(action: string, fields: Record<string, unknown> = {}) => host.request<T>('calendar.sync', { action, ...fields })
  const oauth = (redirectUri: string) => createGoogleCalendarOAuth({
    clientId: clientId!,
    clientSecret,
    redirectUri,
    request: (url, init) => fetch(url, { ...init, redirect: 'error' }),
  })
  const sealText = async (value: string) => (await encryption.encryptStringAsync(value)).toString('base64')
  const unsealText = async (encrypted: string) => {
    try {
      return (await encryption.decryptStringAsync(Buffer.from(encrypted, 'base64'))).result
    } catch {
      throw new DesktopError('credential_store', '本地凭据无法解密（可能因应用名称或密钥变更），请重新授权 Google 日历或重新添加 ICS 订阅')
    }
  }
  const seal = (grant: GoogleCalendarGrant) => sealText(JSON.stringify(grant))
  let authorizing = false
  const refreshing = new Map<string, Promise<string>>()
  const eventKit = createDesktopEventKitBridge()
  let stopWatch: (() => void) | undefined
  let changeTimer: ReturnType<typeof setTimeout> | undefined
  const startWatch = () => {
    if (process.platform !== 'darwin' || stopWatch) return
    stopWatch = eventKit.watch(() => {
      clearTimeout(changeTimer)
      changeTimer = setTimeout(() => { void syncSystemCalendars().catch(() => {}) }, 750)
    }, () => { stopWatch = undefined })
  }
  let background: Promise<void> | undefined
  const timer = setInterval(() => {
    background ??= syncSelectedCalendars().catch(() => {}).finally(() => { background = undefined })
  }, CALENDAR_BACKGROUND_SYNC_INTERVAL_MS)
  timer.unref()
  app.once('will-quit', () => {
    clearInterval(timer)
    clearTimeout(changeTimer)
    stopWatch?.()
    void coordinator.close()
  })

  async function syncSystemCalendars() {
    await syncSelectedCalendars('eventkit')
  }

  async function syncSelectedCalendars(provider?: string) {
    const connections = await rpc<Array<{ id: string; provider: string }>>('connections')
    if (connections.some(item => item.provider === 'eventkit')) startWatch()
    for (const connection of connections) {
      if (provider && connection.provider !== provider) continue
      if (connection.provider === 'google' && !await enabled()) continue
      if (connection.provider === 'ics' && !await secureStorage()) continue
      const calendars = await rpc<{ selected: Array<{ calendar_id: string }> }>('calendars', { connectionId: connection.id })
      for (const calendar of calendars.selected) {
        try { await dispatch({ action: 'refresh', connectionId: connection.id, calendarId: calendar.calendar_id }, true) }
        catch { /* 保留最后一次成功的镜像。 */ }
      }
    }
  }

  async function authorize() {
    if (authorizing) throw new DesktopError('conflict', 'Google 日历授权正在进行')
    authorizing = true
    const server = createServer()
    const signal = AbortSignal.timeout(120_000)
    try {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening', { signal })
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error('无法启动日历授权回调')
      const origin = `http://127.0.0.1:${address.port}`
      const flow = oauth(`${origin}/calendar-oauth`)
      const { url, state, verifier } = flow.begin()
      const code = await new Promise<string>((resolve, reject) => {
        let consumed = false
        const abort = () => reject(new Error('Google 日历授权超时'))
        signal.addEventListener('abort', abort, { once: true })
        server.on('request', (request, response) => {
          let callback: URL
          try { callback = new URL(request.url ?? '/', origin) }
          catch { response.writeHead(400).end(); return }
          if (consumed || request.method !== 'GET' || callback.origin !== origin || callback.pathname !== '/calendar-oauth' || callback.searchParams.get('state') !== state) {
            response.writeHead(400).end()
            return
          }
          consumed = true
          signal.removeEventListener('abort', abort)
          const value = callback.searchParams.get('code')
          response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
            .end('请返回咕咕查看授权结果。')
          server.close()
          if (value && value.length <= 4096) resolve(value)
          else reject(new Error('Google 日历授权未完成'))
        })
        void shell.openExternal(url.toString()).catch(reject)
      })
      const grant = await flow.exchange(code, verifier, signal)
      if (!grant.refreshToken) throw new Error('Google 日历未授予离线权限')
      await rpc('add', { sealedGrant: await seal(grant) })
      return {}
    } finally {
      server.close()
      server.closeAllConnections()
      authorizing = false
    }
  }

  async function token(connectionId: string) {
    const existing = refreshing.get(connectionId)
    if (existing) return existing
    const pending = (async () => {
      const encrypted = await rpc<string>('grant', { connectionId })
      const grant = JSON.parse(await unsealText(encrypted)) as GoogleCalendarGrant
      if (grant.expiresAtMs > Date.now() + 60_000) return grant.accessToken
      if (!grant.refreshToken) throw new Error('请重新授权 Google 日历')
      const next = await oauth('http://127.0.0.1').refresh(grant.refreshToken, AbortSignal.timeout(30_000))
      await rpc('save-grant', { connectionId, sealedGrant: await seal({ ...next, refreshToken: next.refreshToken ?? grant.refreshToken }) })
      return next.accessToken
    })().finally(() => refreshing.delete(connectionId))
    refreshing.set(connectionId, pending)
    return pending
  }

  async function executeCommand(command: Record<string, unknown>): Promise<unknown> {
    const { action, connectionId, calendarId, after, discover } = command
    if (action === 'import-ics') {
      const { source, timeZone, preview } = command
      return host.request('calendar.import-ics', { source, timeZone, preview })
    }
    if (action === 'status') return { google: await enabled(), ics: await secureStorage(), eventkit: process.platform === 'darwin' }
    if (action === 'authorize-eventkit') {
      if (!(await eventKit.authorize(AbortSignal.timeout(90_000))).authorized)
        throw new DesktopError('forbidden', '请在 macOS 系统设置中允许咕咕访问日历')
      const result = await rpc('add-eventkit')
      startWatch()
      return result
    }
    if (action === 'authorize') {
      if (!await enabled()) throw new DesktopError('invalid_request', '桌面 Google 日历尚未配置')
      return authorize()
    }
    if (action === 'connections') {
      const result = await rpc<Array<{ id: string; provider: string }>>(action)
      if (result.some(item => item.provider === 'eventkit')) startWatch()
      return result
    }
    if (action === 'subscribe') {
      const { label, url } = command
      if (!await secureStorage() || typeof label !== 'string' || !label.trim() || label.length > 120 ||
          typeof url !== 'string' || !url.trim() || url.length > 4096)
        throw new DesktopError('invalid_request', '无法保存 ICS 订阅，请检查订阅名称、地址和安全存储')
      return rpc('subscribe', { label, url, sealedGrant: await sealText(url) })
    }
    if (typeof connectionId !== 'string' || !/^[0-9a-f-]{36}$/u.test(connectionId) ||
        !['calendars', 'select', 'unselect', 'refresh', 'events', 'disconnect'].includes(String(action)))
      throw new DesktopError('invalid_request', '日历同步操作无效')
    const connections = await rpc<Array<{ id: string; provider: string }>>('connections')
    const source = connections.find(item => item.id === connectionId)
    if (!source) throw new DesktopError('not_found', '日历连接不存在')
    if (source.provider === 'eventkit') {
      const signal = AbortSignal.timeout(25_000)
      if (action === 'calendars' && discover === true) {
        const local = await rpc<{ selected: unknown[] }>('calendars', { connectionId })
        return { selected: local.selected, available: await eventKit.calendars(signal) }
      }
      if (action === 'select' || action === 'refresh') {
        if (typeof calendarId !== 'string' || !calendarId || calendarId.length > 4096 || calendarId.includes('\0'))
          throw new DesktopError('invalid_request', '系统日历标识无效')
        const calendar = (await eventKit.calendars(signal)).find(item => item.id === calendarId)
        if (!calendar) throw new DesktopError('not_found', '系统日历不存在')
        const fields = { connectionId, calendarId }
        const snapshot = await rpc<{ revision: number } | null>('prepare-eventkit', {
          ...fields, ...(action === 'select' ? { label: calendar.label } : {}),
        })
        if (!snapshot) return { status: 'disconnected' }
        const now = Date.now(), day = 86_400_000
        const events = await eventKit.events(calendarId, new Date(now - 60 * day), new Date(now + 300 * day), signal)
        return rpc('save-eventkit', { ...fields, events, revision: snapshot.revision })
      }
    }
    if (source.provider === 'ics' && action === 'refresh') {
      if (!await secureStorage()) throw new DesktopError('invalid_request', '系统安全存储不可用')
      const encrypted = await rpc<string>('grant', { connectionId })
      const url = await unsealText(encrypted)
      return rpc('refresh-feed', { connectionId, url })
    }
    if (source.provider === 'ics' && action === 'select') throw new DesktopError('invalid_request', 'ICS 订阅无需选择子日历')
    const requiresToken = source.provider === 'google' &&
      (action === 'select' || action === 'refresh' || (action === 'calendars' && discover === true))
    if (requiresToken && !await enabled()) throw new DesktopError('invalid_request', '桌面 Google 日历尚未配置')
    return rpc(String(action), {
      connectionId, ...(typeof calendarId === 'string' ? { calendarId } : {}),
      ...(typeof after === 'string' ? { after } : {}), discover: discover === true && source.provider === 'google',
      ...(requiresToken ? { accessToken: await token(connectionId) } : {}),
    })
  }
  async function dispatch(command: Record<string, unknown>, automatic = false): Promise<unknown> {
    const { action, connectionId, calendarId } = command
    if ((action === 'refresh' || action === 'select') &&
        typeof connectionId === 'string' && typeof calendarId === 'string') {
      return coordinator.run({ ownerId: 'desktop', connectionId, calendarId }, async signal => {
        signal.throwIfAborted()
        const result = await executeCommand(command)
        if (!result || typeof result !== 'object' || !('status' in result) ||
            (result.status !== 'updated' && result.status !== 'stale' && result.status !== 'disconnected'))
          throw new DesktopError('storage_error', '日历同步结果无效')
        return { status: result.status }
      }, AbortSignal.timeout(120_000), automatic)
    }
    const result = await executeCommand(command)
    if (action === 'subscribe' || action === 'disconnect' || action === 'unselect') publish()
    return result
  }
  return (command: Record<string, unknown>) => dispatch(command)
}
