import { ref, type Ref } from 'vue'
import type { PendingQueueChange } from '@gugu/core/agent-sessions'
import { i18n } from '@/i18n'
import { agentApi } from '@/services/api'
import { showAppError } from '@/composables/core/useAppToast'
import type { ChatFile, ChatMessage, ChatReference, ChatSession, ChatStatusItem, QueuedMessagePayload } from '../chatTypes'
import { createPendingQueueKey, getDraftPendingQueueId, getSessionPendingQueueId, isPendingQueueRecoveryNeeded, setPendingQueueRecoveryNeeded } from './chatPendingQueueStorage'
import { steeredMessages, steerSyncKey } from './steeredMessage'
import { dispatchPendingQueueItem } from './chatPendingQueueDispatch'

export interface QueuedMessage extends QueuedMessagePayload {
  steeringRunId?: string
  queueId: string
  sessionId: number | null
  viewGeneration: number
}

type QueuePayload = Pick<QueuedMessagePayload, 'key' | 'text' | 'attachments' | 'references' | 'modelId'>

export interface ChatQueueAccess {
  steer?: (queueId: string, sessionId: number, key: number, runId: string) => Promise<{ accepted: boolean }>
  replace: (queueId: string, items: QueuePayload[]) => Promise<unknown>
  patch: (queueId: string, sessionId: number | null, items: QueuePayload[], removedKeys?: number[], change?: PendingQueueChange) => Promise<unknown>
  claim: (queueId: string, sessionId: number, key: number) => Promise<{ claim_token: string | null; reason?: string; text?: string }>
  release: (queueId: string, sessionId: number, key: number, claimToken: string) => Promise<unknown>
}

interface QueueOptions {
  messages: Ref<ChatMessage[]>
  sessionId: Ref<number | null>
  sessions: Ref<ChatSession[]>
  mkid: () => number
  now: () => string
  getViewGeneration: () => number
  scrollBottom: (force?: boolean) => Promise<void>
  clearStatus: () => void
  setStatus: (item: ChatStatusItem) => void
  thinkingItem: () => ChatStatusItem
  queueAccess?: ChatQueueAccess
  runAccess?: unknown
  readPendingQueue?: (id: string) => Promise<{ items: QueuedMessagePayload[] }>
  onQueuePersistenceError?: (error: unknown) => void
  onQueueDispatchError?: (error: unknown) => void
}

export function createDraftQueueRecovery(options: {
  sessionId: Ref<number | null>
  isDisposed: () => boolean
  read: (id: string) => Promise<{ items: QueuedMessagePayload[] }>
  readImported: () => Promise<{ queues: Array<{ items: QueuedMessagePayload[] }> }>
  restore: (items: QueuedMessagePayload[]) => void
  hasPending: () => boolean
}) {
  return async function recoverPendingQueue() {
    try {
      const localSnapshot = isPendingQueueRecoveryNeeded()
        ? await options.read(getDraftPendingQueueId()).catch(() => ({ items: [] }))
        : { items: [] }
      const importedSnapshots = await options.readImported().catch(() => ({ queues: [] }))
      if (options.isDisposed() || options.sessionId.value != null) return
      const items = [...localSnapshot.items, ...importedSnapshots.queues.flatMap(queue => queue.items)]
      options.restore(items)
      setPendingQueueRecoveryNeeded(items.length > 0 || options.hasPending())
    } catch {
      // 恢复标记留给下次打开聊天时使用。
    }
  }
}

export function useChatQueue(
  options: QueueOptions,
  streaming: Ref<boolean>,
  currentRunId: () => string | undefined,
  sendQueued: (text: string, attachments: ChatFile[], references: ChatReference[], key: number,
    generation: number, sessionId: number | null, queueId: string, claimToken: string | null,
    modelId: string | undefined, onWaiting: () => void) => Promise<void>,
) {
  const { messages, mkid, now, sessionId } = options
  const draftPendingQueueId = getDraftPendingQueueId()
  const queueIdForSession = (id: number | null) => id === null ? draftPendingQueueId : getSessionPendingQueueId(id)
  // 当前页面缓存已恢复的会话队列；其权威数据在服务端，跨浏览器按 session_id 聚合。
  // 切换会话只过滤展示/消费目标，不清空其他会话的队列。
  const pendingQueue = ref<QueuedMessage[]>([])
  const cancelledQueueKeys = new Set<string>()
  const dispatchingQueueKeys = new Set<string>()
  const takingQueueKeys = new Set<string>()
  const persistedQueueItems = new Set<string>()
  // 已确认发送的条目可能还在较早发出的队列快照里。
  const acceptedQueueKeys = new Set<string>()
  function acknowledgeQueued(identity: string) {
    acceptedQueueKeys.add(identity)
    persistedQueueItems.delete(identity)
    pendingQueue.value = pendingQueue.value.filter(item => queueIdentity(item) !== identity)
  }
  // 队列增量写入按顺序提交，避免同一标签里的移除/迁移请求乱序。
  let pendingQueueWrite = Promise.resolve()
  let drainingPendingQueue = false
  let drainingView: { sessionId: number | null; viewGeneration: number } | null = null
  let drainRequestedForAnotherView = false
  function enqueuePendingQueueWrite(task: () => Promise<void>) {
    pendingQueueWrite = pendingQueueWrite.catch(() => {}).then(task)
    return pendingQueueWrite
  }

  function queueIdentity(item: Pick<QueuedMessage, 'queueId' | 'key'>) {
    return `${item.queueId}:${item.key}`
  }

  function toPayload(item: QueuedMessage) {
    return {
      key: item.key,
      text: item.text,
      // 只发送可持久化的附件字段，预览 URL 和响应式对象留在当前页面。
      attachments: item.attachments.map(({
        attach_id, file_path, name, ext, size, size_bytes, kind, mime,
        qq_face, quoted, upload, duration, img_width, img_height, transcript,
      }) => ({
        attach_id, ...(attach_id ? {} : { file_path }), name, ext, size, size_bytes,
        kind, mime, qq_face, quoted, upload, duration, img_width, img_height, transcript,
      })),
      references: JSON.parse(JSON.stringify(item.references)) as ChatReference[],
      ...(item.modelId ? { modelId: item.modelId } : {}),
    }
  }

  const queueAccess: ChatQueueAccess = options.queueAccess ?? {
    replace: agentApi.updatePendingQueue,
    patch: agentApi.patchPendingQueue,
    claim: agentApi.claimPendingQueueItem,
    steer: agentApi.steerPendingQueueItem,
    release: agentApi.releasePendingQueueItem,
  }

  function persistDraftQueue(queueId: string) {
    const draftItems = pendingQueue.value.filter(item => item.queueId === queueId && item.sessionId == null)
    const items = draftItems.map(toPayload)
    return enqueuePendingQueueWrite(async () => {
      await queueAccess.replace(queueId, items)
      for (const item of draftItems) persistedQueueItems.add(queueIdentity(item))
      if (items.length || pendingQueue.value.length) setPendingQueueRecoveryNeeded(true)
    })
  }

  function persistQueueItem(item: QueuedMessage) {
    if (item.sessionId == null) return persistDraftQueue(item.queueId)
    return enqueuePendingQueueWrite(async () => {
      await queueAccess.patch(item.queueId, item.sessionId!, [toPayload(item)])
      persistedQueueItems.add(queueIdentity(item))
      setPendingQueueRecoveryNeeded(true)
    })
  }

  function ensureQueueItemPersisted(item: QueuedMessage) {
    if (persistedQueueItems.has(queueIdentity(item))) return pendingQueueWrite.catch(() => {})
    return persistQueueItem(item)
  }

  function removePersistedQueueItem(item: QueuedMessage) {
    if (item.sessionId == null) return persistDraftQueue(item.queueId)
    return enqueuePendingQueueWrite(async () => {
      await queueAccess.patch(item.queueId, item.sessionId!, [], [item.key])
    })
  }

  function clearPendingQueue(clearOrphanedStorage = false) {
    const previousSessionId = sessionId.value
    // 已有会话的队列继续留在本地和服务端；新建对话只清理尚未绑定会话的草稿项。
    if (previousSessionId == null && clearOrphanedStorage) {
      const draftItems = pendingQueue.value.filter(item => item.sessionId == null)
      const draftQueueIds = new Set(draftItems.map(item => item.queueId))
      for (const item of draftItems) persistedQueueItems.delete(queueIdentity(item))
      pendingQueue.value = pendingQueue.value.filter(item => item.sessionId != null)
      for (const queueId of draftQueueIds) {
        void persistDraftQueue(queueId).catch(error => options.onQueuePersistenceError?.(error))
      }
    }
  }

  function restorePendingQueueForScope(targetSessionId: number | null, serverItems: QueuedMessagePayload[]) {
    const previousItems = pendingQueue.value.filter(item => item.sessionId === targetSessionId)
    const steeringRunIds = new Map(previousItems.map(item => [queueIdentity(item), item.steeringRunId]))
    const delivered = targetSessionId !== null && targetSessionId === sessionId.value ? steeredMessages(messages.value) : null
    const restored = (Array.isArray(serverItems) ? serverItems : [])
      .filter(item => targetSessionId == null ? item.session_id == null : item.session_id === targetSessionId)
      .filter(item => !delivered?.get(item.key)?.dbId)
      .filter(item => !acceptedQueueKeys.has(queueIdentity({ queueId: item.queue_id, key: item.key })))
      .map(item => ({
        ...item,
        queueId: item.queue_id,
        sessionId: targetSessionId,
        steeringRunId: steeringRunIds.get(queueIdentity({ queueId: item.queue_id, key: item.key })),
        // 恢复后绑定当前会话视图；队列归属仍以 sessionId 为准。
        viewGeneration: options.getViewGeneration(),
      }))
    const restoredIdentities = new Set(restored.map(queueIdentity))
    const unsavedLocalItems = previousItems.filter(item =>
      item.sessionId === targetSessionId
      && !delivered?.get(item.key)?.dbId
      && !persistedQueueItems.has(queueIdentity(item))
      && !restoredIdentities.has(queueIdentity(item)),
    )
    for (const item of previousItems) {
      if (!restoredIdentities.has(queueIdentity(item)) && !unsavedLocalItems.includes(item)) {
        persistedQueueItems.delete(queueIdentity(item))
      }
    }
    pendingQueue.value = [
      ...pendingQueue.value.filter(item => item.sessionId !== targetSessionId),
      ...restored,
      ...unsavedLocalItems,
    ]
    for (const item of restored) {
      cancelledQueueKeys.delete(queueIdentity(item))
      persistedQueueItems.add(queueIdentity(item))
    }
    if (serverItems.length) setPendingQueueRecoveryNeeded(true)
  }

  function restorePendingQueueForSession(id: number, serverItems: QueuedMessagePayload[] = []) {
    restorePendingQueueForScope(id, serverItems)
  }

  function restorePendingQueueForDraft(items: QueuedMessagePayload[]) {
    restorePendingQueueForScope(null, items)
  }

  async function changeQueued(queueId: string, change: PendingQueueChange) {
    const item = pendingQueue.value.find(value => value.queueId === queueId && value.key === change.key)
    if (!item || item.sessionId !== sessionId.value || item.claimed || item.steering || item.steeringRunId) return false
    const identity = queueIdentity(item)
    if (takingQueueKeys.has(identity) || dispatchingQueueKeys.has(identity)) return false
    if (change.kind === 'take') takingQueueKeys.add(identity)
    const targetSession = item.sessionId
    const target = change.kind === 'move' ? pendingQueue.value.find(value => value.queueId === queueId && value.key === change.target) : undefined
    try {
      if (change.kind === 'take') {
        const persisted = ensureQueueItemPersisted(item)
        await enqueuePendingQueueWrite(async () => {
          await persisted
          await queueAccess.patch(queueId, targetSession, [], [], change)
          acknowledgeQueued(identity)
          if (queueIdentity(item) !== identity) acknowledgeQueued(queueIdentity(item))
        })
        return true
      }
      // 排序比较整条队列，先按当前顺序持久化尚未落库的参与项。
      const itemsToPersist = change.kind === 'move'
        ? pendingQueue.value.filter(value => value.queueId === queueId && value.sessionId === targetSession)
        : [item]
      for (const queued of itemsToPersist) {
        // 已确认发送或被移除的条目不能由旧视图重新写回。
        if (queued.sessionId !== targetSession || !pendingQueue.value.includes(queued)) break
        await ensureQueueItemPersisted(queued)
      }
      await enqueuePendingQueueWrite(async () => {
        await queueAccess.patch(queueId, targetSession, [], [], change)
        if (targetSession !== null) return
        const from = pendingQueue.value.indexOf(item)
        if (from < 0) return
        if (change.kind === 'edit') item.text = change.text.trim()
        else if (target) {
          const to = pendingQueue.value.indexOf(target)
          if (to < 0) return
          pendingQueue.value.splice(from, 1)
          pendingQueue.value.splice(to, 0, item)
        }
      })
      return true
    } catch (error) {
      const conflict = error instanceof Error
        && (('code' in error && error.code === 'conflict') || ('status' in error && error.status === 409))
      showAppError(i18n.global.t(conflict ? 'chatUi.pendingQueueDispatchConflict' : 'errors.requestFailed'))
      return false
    } finally {
      if (change.kind === 'take') {
        takingQueueKeys.delete(identity)
        takingQueueKeys.delete(queueIdentity(item))
        void refreshSessionPendingQueue()
        if (!streaming.value && sessionId.value === item.sessionId) void drainPendingQueue().catch(() => {})
      } else await refreshSessionPendingQueue()
    }
  }

  async function steerQueued(queueId: string, key: number) {
    const findItem = () => pendingQueue.value.find(value => value.queueId === queueId && value.key === key)
    const item = findItem()
    const runId = currentRunId()
    if (!queueAccess.steer || !item || item.sessionId == null || item.sessionId !== sessionId.value || !runId) return
    if (item.claimed || item.steering || item.steeringRunId || takingQueueKeys.has(queueIdentity(item))) return
    const viewGeneration = options.getViewGeneration()
    const sameView = () => viewGeneration === options.getViewGeneration() && sessionId.value === item.sessionId
    item.steeringRunId = runId
    try {
      await ensureQueueItemPersisted(item)
      const result = await queueAccess.steer(queueId, item.sessionId, key, runId)
      if (!result.accepted) throw new Error('引导未接收')
      if (sameView() && findItem()?.steeringRunId === runId && showSteered(runId, item, item))
        void options.scrollBottom(true)
    } catch {
      const current = findItem()
      if (current?.steeringRunId !== runId) return
      delete current.steeringRunId
      if (sameView())
        options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.pendingQueueDispatchConflict') })
    }
  }

  function removeQueued(queueId: string, key: number) {
    const index = pendingQueue.value.findIndex(item => item.queueId === queueId && item.key === key)
    if (index !== -1) {
      if (pendingQueue.value[index]?.steeringRunId || takingQueueKeys.has(queueIdentity(pendingQueue.value[index]!))) return
      const [item] = pendingQueue.value.splice(index, 1)
      const identity = queueIdentity(item)
      persistedQueueItems.delete(identity)
      if (dispatchingQueueKeys.has(identity)) cancelledQueueKeys.add(identity)
      void removePersistedQueueItem(item).catch(error => options.onQueuePersistenceError?.(error))
    }
  }

  async function drainPendingQueue() {
    const drainViewGeneration = options.getViewGeneration()
    const drainSessionId = sessionId.value
    if (drainingPendingQueue) {
      if (drainingView && (
        drainingView.viewGeneration !== drainViewGeneration
        || drainingView.sessionId !== drainSessionId
      )) drainRequestedForAnotherView = true
      return
    }
    drainingPendingQueue = true
    drainingView = { sessionId: drainSessionId, viewGeneration: drainViewGeneration }
    const drainViewIsCurrent = () =>
      drainViewGeneration === options.getViewGeneration() && sessionId.value === drainSessionId
    // 终止 run 后立即排水，会撞上后端 cancel 尚未收口的窗口（claim 返回
    // session_active）。按固定节奏重试同一条，重试期不把整条队列卡死。
    let sessionActiveRetries = 0
    let claimReason = ''
    try {
      while (pendingQueue.value.length) {
        if (!drainViewIsCurrent()) return
        const next = pendingQueue.value.find(item => item.sessionId === drainSessionId)
        if (!next) return
        if (streaming.value || waitingForInteraction()) return
        let claimedText: string | undefined
        let dispatched = false
        const identity = queueIdentity(next)
        if (next.sessionId !== null && steeredMessages(messages.value).get(next.key)?.dbId) {
          acknowledgeQueued(identity)
          continue
        }
        if (takingQueueKeys.has(identity)) return
        dispatchingQueueKeys.add(identity)
        try {
          dispatched = await dispatchPendingQueueItem(next.queueId, next.key, {
            findItem: (queueId, key) => pendingQueue.value.find(item => item.queueId === queueId && item.key === key),
            persist: ensureQueueItemPersisted,
            claim: async item => {
              if (item.sessionId == null) return null
              const response = await queueAccess.claim(item.queueId, item.sessionId, item.key)
              claimReason = response.reason || ''
              claimedText = response.text
              if (response.claim_token) item.claimed = true
              return response.claim_token
            },
            release: async (item, claimToken) => {
              if (item.sessionId != null) {
                await queueAccess.release(item.queueId, item.sessionId, item.key, claimToken)
              }
            },
            dispatch: async (item, claimToken) => {
              const belongsToCurrentView = item.sessionId === sessionId.value
                && item.viewGeneration === options.getViewGeneration()
              if (belongsToCurrentView) {
                options.clearStatus()
                options.setStatus(options.thinkingItem())
              }
              let yielded: (() => void) | undefined
              const executionSlotReleased = new Promise<void>(resolve => { yielded = resolve })
              const sending = sendQueued(claimedText ?? item.text, item.attachments, item.references, item.key, item.viewGeneration,
                item.sessionId, item.queueId, claimToken, item.modelId, () => {
                  if (!pendingQueue.value.some(value => queueIdentity(value) === queueIdentity(item))) yielded?.()
                })
              await Promise.race([sending, executionSlotReleased])
              if (options.runAccess && claimToken && item.sessionId != null
                && pendingQueue.value.some(value => queueIdentity(value) === queueIdentity(item))) {
                // 桌面准入原子消费令牌。仍有效的令牌可释放，已准入或换租令牌的队列不受影响。
                const released = await queueAccess.release(item.queueId, item.sessionId, item.key, claimToken)
                if (released === true) {
                  const pending = pendingQueue.value.find(value => queueIdentity(value) === queueIdentity(item))
                  if (pending) pending.claimed = false
                }
              }
            },
            isCancelled: item => cancelledQueueKeys.has(queueIdentity(item)),
            onPersistError: error => options.onQueuePersistenceError?.(error),
            onDispatchError: error => options.onQueueDispatchError?.(error),
          })
        } catch {
          return
        } finally {
          dispatchingQueueKeys.delete(identity)
          cancelledQueueKeys.delete(identity)
        }
        if (!dispatched) {
          if (!drainViewIsCurrent()) return
          if (!pendingQueue.value.some(item => queueIdentity(item) === identity)) continue
          // claim 因会话仍在生成（含终止收口窗口）被拒：等待后重试同一条。
          if (claimReason === 'queue_changed' && options.readPendingQueue && ++sessionActiveRetries <= 8) {
            await refreshSessionPendingQueue()
            continue
          }
          if (claimReason === 'session_active' && ++sessionActiveRetries <= 8) {
            await new Promise(resolve => setTimeout(resolve, 2000))
            if (!drainViewIsCurrent() || streaming.value) return
            continue
          }
          return
        }
        // 队列项保留到后端与用户消息同一事务确认；请求失败或刷新不会提前丢失。
        // 若后端没有发出 session_id 确认，条目仍在队列中；停止自动重试，避免失败时循环发送。
        if (pendingQueue.value.some(item => queueIdentity(item) === identity)) return
      }
    } finally {
      drainingPendingQueue = false
      drainingView = null
      const shouldDrainCurrentView = drainRequestedForAnotherView
      drainRequestedForAnotherView = false
      if (shouldDrainCurrentView && !streaming.value && pendingQueue.value.some(item => item.sessionId === sessionId.value)) {
        queueMicrotask(() => { void drainPendingQueue().catch(() => {}) })
      }
    }
  }

  // 新对话首轮开始时暂时还没有服务端 session_id；收到真实 ID 后，把同一源视图的
  // 草稿队列项迁移到该会话，并持久化迁移后的逐项归属。
  function resolvePendingSession(
    realId: number,
    sourceViewGeneration = options.getViewGeneration(),
  ) {
    const migrated: QueuedMessage[] = []
    const oldIdentities = new Map<QueuedMessage, string>()
    const targetQueueId = getSessionPendingQueueId(realId)
    for (const item of pendingQueue.value) {
      if (item.sessionId == null && item.viewGeneration === sourceViewGeneration) {
        const identity = queueIdentity(item)
        oldIdentities.set(item, identity)
        item.sessionId = realId
        item.queueId = targetQueueId
        if (takingQueueKeys.has(identity)) takingQueueKeys.add(queueIdentity(item))
        migrated.push(item)
      }
    }
    if (!migrated.length) return
    for (const item of migrated) persistedQueueItems.delete(oldIdentities.get(item)!)
    // 先清理该标签尚未完成的草稿快照写入，再增量写入会话队列。
    void enqueuePendingQueueWrite(async () => {
      await queueAccess.replace(draftPendingQueueId, [])
      const migrating = new Set(migrated)
      const remaining = pendingQueue.value.filter(item => migrating.has(item))
      if (remaining.length) await queueAccess.patch(targetQueueId, realId, remaining.map(toPayload))
      for (const item of remaining) persistedQueueItems.add(queueIdentity(item))
      setPendingQueueRecoveryNeeded(true)
    }).catch(error => options.onQueuePersistenceError?.(error))
  }

  let pendingQueueRefreshPromise: Promise<void> | null = null
  let pendingQueueRefreshRequested = false
  function refreshSessionPendingQueue(): Promise<void> {
    const readPendingQueue = options.readPendingQueue
    if (!readPendingQueue || sessionId.value == null) return Promise.resolve()
    pendingQueueRefreshRequested = true
    if (pendingQueueRefreshPromise) return pendingQueueRefreshPromise

    pendingQueueRefreshPromise = (async () => {
      while (pendingQueueRefreshRequested) {
        pendingQueueRefreshRequested = false
        const id = sessionId.value
        if (id == null) continue
        try {
          await pendingQueueWrite.catch(() => {})
          const snapshot = await readPendingQueue(getSessionPendingQueueId(id))
          if (sessionId.value !== id) continue
          restorePendingQueueForSession(id, snapshot.items)
          setPendingQueueRecoveryNeeded(snapshot.items.length > 0 || pendingQueue.value.length > 0)
          if (snapshot.items.length && !streaming.value) void drainPendingQueue().catch(() => {})
        } catch {
          // SSE 重连或下一次队列变更会再次校准；不以定时请求掩盖暂时性失败。
        }
      }
    })().finally(() => {
      pendingQueueRefreshPromise = null
      if (pendingQueueRefreshRequested) void refreshSessionPendingQueue()
    })
    return pendingQueueRefreshPromise
  }

  async function enqueue(
    text: string, atts: ChatFile[], refs: ChatReference[], modelId: string | undefined,
    viewGeneration: number, scroll: boolean, stillCurrent: () => boolean, shouldSteer: () => boolean,
  ) {
    // 等待状态对齐期间，新对话可能已经拿到正式会话 ID。
    // 入队时从同一个会话状态生成队列标识和归属。
    const queuedSession = sessionId.value
    const pendingQueueId = queueIdForSession(queuedSession)
    const item: QueuedMessage = {
      key: createPendingQueueKey(),
      queue_id: pendingQueueId,
      queueId: pendingQueueId,
      text, attachments: atts, references: refs,
      ...(modelId ? { modelId } : {}),
      sessionId: queuedSession, viewGeneration,
    }
    pendingQueue.value.push(item)
    if (scroll) void options.scrollBottom(true)
    setPendingQueueRecoveryNeeded(true)
    try {
      await persistQueueItem(item)
      if (stillCurrent() && streaming.value && shouldSteer() && atts.every(file => file.attach_id))
        await steerQueued(pendingQueueId, item.key)
      if (!streaming.value && stillCurrent()) void drainPendingQueue().catch(() => {})
    } catch (error) {
      options.onQueuePersistenceError?.(error)
    }
  }

  function waitingForInteraction() {
    return messages.value.some(({ interaction }) => interaction?.toolCallId && !interaction.delegated
      && !interaction.resolved && !interaction.expired
      && (!interaction.expiresAt || Date.parse(interaction.expiresAt) > Date.now()))
  }

  function shouldQueueInput(fromInput: boolean) {
    return streaming.value || (fromInput && sessionId.value !== null
      && (waitingForInteraction() || options.sessions.value.some(session => session.id === sessionId.value && session.isRunning)))
  }

  function showSteered(runId: string, entry: { key: number; text: string }, queued?: QueuedMessage) {
    if (steeredMessages(messages.value).has(entry.key)) return false
    const syncKey = steerSyncKey(runId, entry.key)
    messages.value.push({
      id: mkid(), role: 'user', runId, text: entry.text, time: now(), _syncKey: syncKey,
      ...(queued?.attachments?.length ? { files: queued.attachments } : {}),
      ...(queued?.references?.length ? { references: queued.references } : {}),
    })
    return true
  }

  function acceptSteered(sid: number, runId: string, entries: Array<{ key: number; text: string }>) {
    for (const entry of entries) {
      if (!Number.isSafeInteger(entry?.key) || typeof entry?.text !== 'string') continue
      const queueId = getSessionPendingQueueId(sid)
      const queued = pendingQueue.value.find(item => item.queueId === queueId && item.key === entry.key)
      acknowledgeQueued(queueIdentity({ queueId, key: entry.key }))
      showSteered(runId, entry, queued)
    }
  }

  function finishSteering(session: number | null, runId: string, visible: boolean) {
    const delivered = visible ? steeredMessages(messages.value) : null
    for (const item of pendingQueue.value) {
      if (item.sessionId !== session || item.steeringRunId !== runId) continue
      const syncKey = steerSyncKey(runId, item.key)
      if (delivered?.get(item.key)?.dbId) {
        acknowledgeQueued(queueIdentity(item))
        continue
      }
      if (visible) messages.value = messages.value.filter(message => message._syncKey !== syncKey)
      delete item.steeringRunId
    }
  }

  return {
    pendingQueue, acknowledgeQueued, enqueue, queueIdentity, queueIdForSession, refreshSessionPendingQueue, finishSteering, acceptSteered, shouldQueueInput,
    isCancelledQueued: (identity: string) => cancelledQueueKeys.has(identity),
    clearPendingQueue, restorePendingQueueForSession, restorePendingQueueForDraft, resolvePendingSession,
    changeQueued, steerQueued, removeQueued, drainPendingQueue,
    waitForPendingQueueWrites: () => pendingQueueWrite.catch(() => {}),
  }
}
