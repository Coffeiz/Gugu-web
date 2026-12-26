import { createHash } from 'node:crypto'
import { bindRemoteSession, createRemoteAuthClient, readRemoteJson } from '@gugu/auth/client'
import type { RemoteSession } from '@gugu/auth/contracts'
import { syncPersonalMemory, type MemoryEndpoint, type MemoryReplicaState } from '@gugu/sync/memory/replica'
import { syncMemoryHistory, type MemoryHistoryProgress, type MemorySummaryChange } from '@gugu/sync/memory/history-replica'
import type { ConfirmedMemoryTurn } from '@gugu/sync/memory/history'
import type { MemoryCompactionLease, MemoryCompactionPayload } from '@gugu/sync/memory/compaction'
import { validateMemoryCompactionResult } from '@gugu/sync/memory/dispatch'
import type { createNativeMemoryHistory } from '@gugu/sync/memory/native-history'
import { DesktopError } from '../../core-host.js'
import { createEncryptedDesktopStore } from './store.js'

type Core = { request<T>(method: string, params: Record<string, unknown>): Promise<T> }
export type DesktopMemorySyncState = MemoryReplicaState & { scope: string; enabled: boolean; history?: MemoryHistoryProgress }
type StateStore = { read(): Promise<DesktopMemorySyncState | null>; write(state: DesktopMemorySyncState): Promise<void> }
const account = (session: RemoteSession) => JSON.stringify([session.origin, session.accountId])

export function createDesktopMemorySyncStore(directory: string, encryption: Parameters<typeof createEncryptedDesktopStore>[2]) {
  return createEncryptedDesktopStore<DesktopMemorySyncState>(directory, 'memory-sync', encryption, value => {
    const state = value as DesktopMemorySyncState | null
    if (!state || typeof state.scope !== 'string' || typeof state.enabled !== 'boolean'
      || typeof state.cursor !== 'string' || !/^\d{1,18}$/u.test(state.cursor) || !Array.isArray(state.records))
      throw new TypeError('记忆同步状态无效')
    return state
  }, { onUnreadable: 'reset' })
}

export function createDesktopMemorySync(core: Core, request: typeof fetch, stateStore: StateStore, options?: {
  deviceId(): Promise<string>
  compact(payload: MemoryCompactionPayload, signal: AbortSignal): Promise<{ summary: string }>
}) {
  const auth = createRemoteAuthClient(request)
  let session: RemoteSession | null = null
  let active = new AbortController()
  let running = false
  let more = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let failures = 0

  async function delegated() {
    const current = session
    if (!current?.memorySync || active.signal.aborted) return false
    const local = await stateStore.read()
    return Boolean(local?.enabled && local.scope === account(current) && current === session && !active.signal.aborted)
  }

  async function reconcile(current: RemoteSession, signal: AbortSignal) {
    const scope = account(current)
    const state = await stateStore.read()
    if (!state?.enabled || state.scope !== scope) return
    signal.throwIfAborted()
    const send = bindRemoteSession(request)(current)
    if (!send) return
    async function remote<T>(path: string, method?: 'POST', input?: unknown): Promise<T> {
      const response = await send!('/api/v1/sync/memory/' + path, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        ...(method ? { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) } : {}),
      })
      if (!response.ok) {
        await response.body?.cancel()
        if (response.status === 401 || response.status === 403) throw new DesktopError('session_expired', '设备的记忆同步授权不可用')
        throw new DesktopError('storage_error', '记忆同步暂时失败')
      }
      return await readRemoteJson(response, 16 * 1024 * 1024) as T
    }
    const command = <T>(params: Record<string, unknown>) => core.request<T>('agent.memory.sync', params)
    const success = await syncPersonalMemory(scope, {
      load: async () => state,
      async read(target) {
        signal.throwIfAborted()
        const encoded = await command<string | null>({ action: 'read', target })
        return encoded === null ? undefined : Buffer.from(encoded, 'base64').toString('utf8')
      },
      async apply(target, before, content) {
        const expected = before === undefined ? null : createHash('sha256').update(before).digest('hex')
        const input = { action: 'apply', target, expected }
        signal.throwIfAborted()
        if (content === undefined) return command<boolean>({ ...input, offset: 0, chunk: null, final: true })
        const encoded = Buffer.from(content).toString('base64')
        if (!encoded) return command<boolean>({ ...input, offset: 0, chunk: '', final: true })
        for (let offset = 0; offset < encoded.length; offset += 48_000) {
          signal.throwIfAborted()
          const final = offset + 48_000 >= encoded.length
          const result = await command<boolean | null>({ ...input, offset, final, chunk: encoded.slice(offset, offset + 48_000) })
          if (final) return result === true
        }
        return false
      },
      async save(value) {
        signal.throwIfAborted()
        await stateStore.write({ ...state, ...value, scope, enabled: true })
      },
    }, {
      push: mutation => remote<Awaited<ReturnType<MemoryEndpoint['push']>>>('push', 'POST', mutation),
      pull: cursor => remote<Awaited<ReturnType<MemoryEndpoint['pull']>>>('pull?cursor=' + encodeURIComponent(cursor)),
    }, signal)
    if (!success) { more = true; return }
    if (!options) return
    const memory = <T>(params: Record<string, unknown>) => core.request<T>('agent.memory.history', params)
    const namespace = scope + ':' + await options.deviceId()
    const history = await syncMemoryHistory(state.history ?? { upload: '0', download: '0', summaries: '0' }, {
      next: cursor => memory<Awaited<ReturnType<ReturnType<typeof createNativeMemoryHistory>['next']>>>({ action: 'next', cursor, namespace }),
      async confirm(native, sequence) { await memory({ action: 'confirm', native, sequence }) },
      async apply(turn) {
        const encoded = Buffer.from(JSON.stringify(turn)).toString('base64')
        for (let offset = 0; offset < encoded.length; offset += 48_000) {
          signal.throwIfAborted()
          const final = offset + 48_000 >= encoded.length
          const result = await memory({ action: 'apply', offset, final, chunk: encoded.slice(offset, offset + 48_000) })
          if (final) return result === true
        }
        return false
      },
      applySummary: change => memory<boolean>({ action: 'summary', change }),
    }, {
      append: turn => remote('history', 'POST', turn),
      async pull(cursor) { return (await remote<{ turns: ConfirmedMemoryTurn[] }>('history?cursor=' + encodeURIComponent(cursor))).turns },
      async summaries(cursor) { return (await remote<{ changes: MemorySummaryChange[] }>('compaction/pull?cursor=' + encodeURIComponent(cursor))).changes },
    }, async progress => {
      signal.throwIfAborted()
      const current = await stateStore.read()
      if (current?.enabled && current.scope === scope) await stateStore.write({ ...current, history: progress })
    }, signal)
    if (history === 'more') { more = true; return }
    const pending = await memory<Array<{ streamId: string; turnId: string }>>({ action: 'pending' })
    for (const item of pending) {
      const result = await remote<{ queued: boolean }>('compaction/request', 'POST', { streamId: item.streamId, throughTurnId: item.turnId })
      if (result.queued) await memory({ action: 'confirmCompaction', ...item })
    }
    const { lease } = await remote<{ lease: (MemoryCompactionLease & { payload: MemoryCompactionPayload | null }) | null }>('compaction/claim', 'POST')
    if (!lease) return
    const { payload, ...identity } = lease
    let delta: { summary: string } | null = null
    try {
      if (payload) delta = validateMemoryCompactionResult(await options.compact(payload, AbortSignal.any([signal, AbortSignal.timeout(90_000)])))
    }
    catch { /* WebHost 根据回执尝试下一台在线桌面。 */ }
    signal.throwIfAborted()
    await remote('compaction/finish', 'POST', { lease: identity, delta })
  }

  function wake(delay = 0) {
    if (!session?.memorySync || active.signal.aborted) return
    if (running) { more = true; return }
    if (timer) return
    timer = setTimeout(async () => {
      timer = undefined
      if (!session?.memorySync || active.signal.aborted) return
      const signal = active.signal
      running = true
      let retry = false
      try {
        await reconcile(session, signal)
        failures = 0
      } catch (error) {
        if (!signal.aborted && !(error instanceof DesktopError && error.code === 'session_expired')) {
          failures++
          retry = true
        }
      } finally {
        running = false
        const again = more
        more = false
        if (retry) wake(Math.min(60_000, 1000 * 2 ** Math.min(failures, 6)))
        else if (again) wake(1000)
      }
    }, delay)
    timer.unref()
  }

  function setSession(next: RemoteSession | null) {
    active.abort()
    clearTimeout(timer)
    timer = undefined
    active = new AbortController()
    failures = 0
    session = next
    wake()
  }

  async function configure(current: RemoteSession, enabled: boolean) {
    const scope = account(current)
    const state = await stateStore.read()
    if (enabled && state && state.scope !== scope) throw new DesktopError('session_changed', '本机记忆已绑定另一个 WebHost 账号')
    if (!enabled) {
      setSession(null)
      if (state?.scope === scope) await stateStore.write({ ...state, enabled: false })
    }
    const result = await auth.memorySyncSetting(current, enabled)
    if (result) {
      await stateStore.write({ cursor: '0', records: [], ...state, scope, enabled: true })
      setSession(current)
    }
    return result
  }

  return { wake, setSession, configure, delegated }
}
