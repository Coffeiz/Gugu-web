import { bindRemoteSession } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { desktopPreferenceSyncKeys, parseSyncedPreferences, type SyncedPreferences } from '@gugu/sync/preferences'
import { DesktopError } from '../core-host.js'

export function createDesktopPreferenceSync(request: typeof fetch, changed: () => void,
  readLocal?: () => Promise<SyncedPreferences>) {
  let session: RemoteSession | null = null
  let cached: SyncedPreferences = {}
  let tail: Promise<unknown> = Promise.resolve()
  let queuedRefresh: Promise<void> | undefined
  let initialized = false
  let supported: boolean | undefined

  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = tail.then(run)
    tail = result.catch(() => {})
    return result
  }

  async function confirmSupport(target: RemoteSession) {
    if (supported !== undefined) return supported
    const send = bindRemoteSession(request)(target)
    const response = await send?.('/api/v1/sync/capabilities', { signal: AbortSignal.timeout(4_000) })
    if (!response?.ok) { await response?.body?.cancel(); return false }
    const flags = await response.json() as { preferences?: unknown }
    if (session !== target) return false
    supported = flags?.preferences === 1
    return supported
  }

  async function exchange(target: RemoteSession, patch?: SyncedPreferences, initialize = false) {
    const send = bindRemoteSession(request)(target)
    const query = target.provider === 'self-hosted' ? '?sync=1' : ''
    const path = '/api/v1/preferences' + query + (initialize ? (query ? '&' : '?') + 'initialize=1' : '')
    const response = await send?.(path, {
      signal: AbortSignal.timeout(5_000),
      ...(patch ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) } : {}),
    })
    if (!response?.ok) throw new DesktopError('preferences_sync_failed', '无法同步账号通用设置')
    const data = parseSyncedPreferences(await response.json())
    if (!data) throw new DesktopError('preferences_sync_failed', '账号通用设置响应无效')
    if (session !== target) return
    if (!patch && !initialized && readLocal) {
      const local = await readLocal()
      if (session !== target) return
      const missing = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key =>
        !(key in data) && local[key] != null ? [[key, local[key]]] : []))
      if (Object.keys(missing).length) {
        await exchange(target, missing, true)
        if (session === target) initialized = true
        return
      }
      initialized = true
    }
    const next = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key => key in data ? [[key, data[key]]] : []))
    if (JSON.stringify(next) === JSON.stringify(cached)) return
    cached = next
    changed()
  }

  function refresh(): Promise<void> {
    if (queuedRefresh) return queuedRefresh
    if (!session) return Promise.resolve()
    queuedRefresh = enqueue(async () => {
      queuedRefresh = undefined
      const target = session
      if (target && await confirmSupport(target) && session === target) await exchange(target)
    }).catch(() => { /* 重连、回到前台或收到更新时再读取。 */ })
    return queuedRefresh
  }

  return {
    setSession(next: RemoteSession | null) {
      const target = next && (next.provider === 'official-saas' || next.preferenceSync || next.projectSync) ? next : null
      if (session?.token === target?.token && session?.origin === target?.origin) { refresh(); return }
      session = target
      supported = target?.provider === 'official-saas' || target?.preferenceSync ? true : undefined
      cached = {}
      initialized = false
      changed()
      refresh()
    },
    refresh,
    overlay: () => cached,
    async save(input: unknown) {
      const target = session
      if (!target || !input || typeof input !== 'object' || Array.isArray(input)) return input
      if (supported === undefined) await refresh()
      if (session !== target) throw new DesktopError('session_changed', '远程账号已切换')
      if (!supported) return input
      const local = Object.entries(input).filter(([key]) => !desktopPreferenceSyncKeys.some(field => field === key))
      const patch = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key => Object.hasOwn(input, key)
        ? [[key, (input as Record<string, unknown>)[key]]] : []))
      if (!Object.keys(patch).length) return input
      const validated = parseSyncedPreferences(patch)
      if (!validated) throw new DesktopError('invalid_request', '通用设置无效')
      await enqueue(async () => {
        if (session !== target) throw new DesktopError('session_changed', '远程账号已切换')
        await exchange(target, validated)
        if (session !== target) throw new DesktopError('session_changed', '远程账号已切换')
      })
      return Object.fromEntries(local)
    },
  }
}
