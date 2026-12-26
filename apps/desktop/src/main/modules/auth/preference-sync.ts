import { bindRemoteSession, readRemoteJson } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { desktopPreferenceSyncKeys, parseSyncedPreferences, type SyncedPreferences } from '@gugu/sync/preferences'
import { DesktopError } from '../../core-host.js'

export function createDesktopPreferenceSync(request: typeof fetch, changed: () => void,
  readLocal?: () => Promise<SyncedPreferences>, mirrorLocal?: (patch: SyncedPreferences) => Promise<unknown>) {
  let session: RemoteSession | null = null
  let cached: SyncedPreferences = {}
  let tail: Promise<unknown> = Promise.resolve()
  let queuedRefresh: Promise<void> | undefined
  let initialized = false

  function enqueue<T>(run: () => Promise<T>): Promise<T> {
    const result = tail.then(run)
    tail = result.catch(() => {})
    return result
  }

  async function exchange(target: RemoteSession, patch?: SyncedPreferences, initialize = false): Promise<void | 'local-only'> {
    const send = bindRemoteSession(request)(target)
    const query = target.provider === 'self-hosted' ? '?sync=1' : ''
    const path = '/api/v1/preferences' + query + (initialize ? (query ? '&' : '?') + 'initialize=1' : '')
    const response = await send?.(path, {
      signal: AbortSignal.timeout(5_000),
      ...(patch ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) } : {}),
    })
    if (target.provider === 'managed' && response?.status === 403) {
      const body = await readRemoteJson(response, 4096).catch(() => null) as { error?: { code?: string } } | null
      if (body?.error?.code === 'sync_membership_required') {
        if (session !== target) return
        // 同步权益失效后，旧的云端快照不能覆盖本机新选择。
        initialized = false
        if (Object.keys(cached).length) {
          cached = {}
          changed()
        }
        return 'local-only'
      }
    }
    if (!response?.ok) throw new DesktopError('preferences_sync_failed', '无法同步账号通用设置')
    const data = parseSyncedPreferences(await response.json())
    if (!data) throw new DesktopError('preferences_sync_failed', '账号通用设置响应无效')
    if (session !== target) return
    let local: SyncedPreferences | undefined
    if (!patch && !initialized && readLocal) {
      local = await readLocal()
      if (session !== target) return
      const localPreferences = local
      const missing = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key =>
        !(key in data) && localPreferences[key] != null ? [[key, localPreferences[key]]] : []))
      if (Object.keys(missing).length) {
        if (await exchange(target, missing, true) === 'local-only') return 'local-only'
        if (session === target) initialized = true
        return
      }
      initialized = true
    }
    const next = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key => key in data ? [[key, data[key]]] : []))
    if (JSON.stringify(next) === JSON.stringify(cached)) return
    cached = next
    changed()
    if (mirrorLocal) {
      const baseline = local ?? await readLocal?.().catch(() => undefined)
      if (session !== target) return
      const changedFields = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key =>
        key in data && data[key] !== baseline?.[key] ? [[key, data[key]]] : []))
      if (Object.keys(changedFields).length) await mirrorLocal(changedFields).catch(() => {})
    }
  }

  function refresh(): Promise<void> {
    if (queuedRefresh) return queuedRefresh
    if (!session) return Promise.resolve()
    queuedRefresh = enqueue(async () => {
      queuedRefresh = undefined
      const target = session
      if (target) await exchange(target)
    }).catch(() => { /* 重连、回到前台或收到更新时再读取。 */ })
    return queuedRefresh
  }

  return {
    setSession(next: RemoteSession | null) {
      const target = next?.preferenceSync ? next : null
      if (session?.token === target?.token && session?.origin === target?.origin) { refresh(); return }
      session = target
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
      const local = Object.entries(input).filter(([key]) => !desktopPreferenceSyncKeys.some(field => field === key))
      const patch = Object.fromEntries(desktopPreferenceSyncKeys.flatMap(key => Object.hasOwn(input, key)
        ? [[key, (input as Record<string, unknown>)[key]]] : []))
      if (!Object.keys(patch).length) return input
      const validated = parseSyncedPreferences(patch)
      if (!validated) throw new DesktopError('invalid_request', '通用设置无效')
      const result = await enqueue(async () => {
        if (session !== target) throw new DesktopError('session_changed', '远程账号已切换')
        const mode = await exchange(target, validated)
        if (session !== target) throw new DesktopError('session_changed', '远程账号已切换')
        return mode
      })
      return result === 'local-only' ? input : Object.fromEntries(local)
    },
  }
}
