import { nextTick, computed, onScopeDispose, watch, type Ref } from 'vue'
import { i18n } from '@/i18n'
import { showAppError } from '@/composables/core/useAppToast'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { agentApi } from '@/services/api'
import { accountBoundaryEpoch, getAccountBoundaryEpoch } from '@/utils/accountBoundary'
import type { ChatMessage, ChatSession, QueuedMessagePayload, ChatStatusItem } from '../chatTypes'
import type GuguChatComposer from '../composer/GuguChatComposer.vue'
import { createSessionMessageSynchronizer, mapSessionMessageDelta, mergeSessionMessageDelta } from './sessionMessageSync'
import type { SessionScrollAnchor } from './sessionLifecycle'

export type SessionLoadOutcome = 'loaded' | 'superseded' | 'unavailable' | 'failed'

interface CachedSessionSnapshot {
  messages: ChatMessage[]
  ownerPlatformUserId: string | null
  isGroupSession: boolean
  pagination: { hasMore?: boolean; hasNewer?: boolean; oldestId?: number | null }
  scrollAnchor: SessionScrollAnchor | null
  accountEpoch: number
  savedAt: number
}

/**
 * 会话切换操作的唯一所有权：loadSession/newSession/deleteSession，以及从
 * sessions 派生的 webSessions/imSessions/currentSessionTitle。
 *
 * sessionId/sessions/ownerPlatformUserId/isGroupSession 这几个"当前会话
 * 身份"状态由 useChatConversation 创建并传入——它们同时也被 useChatStream
 * 读写（流里收到 session_id/session_title 事件时），真正双向共享的状态
 * 放在编排层创建一次、两边传引用，比硬塞进某一侧、再靠回调互相通知要简单。
 *
 * 不拥有流式收发本身——切会话/新建会话需要打断正在进行的流，靠注入的
 * abortCtrl/streaming/resumeStream/resetSessionTurn（来自 useChatStream）
 * 完成，这里只负责在正确的时机调用它们。
 */
export interface ChatSessionHistory {
  messages: unknown[]
  pagination?: { hasMore?: boolean; hasNewer?: boolean; oldestId?: number | null; newestId?: number | null }
  active?: boolean
  session?: Pick<ChatSession, 'workspaceName' | 'goalActive' | 'goalStatus' | 'chatType'> & { ownerPlatformUserId?: string | null }
  executionState?: string
  pendingQueue?: QueuedMessagePayload[]
}

export interface ChatSessionHistoryAccess {
  readHistory: (id: number, before?: number) => Promise<ChatSessionHistory>
  readFirstPage?: (id: number) => Promise<ChatSessionHistory>
  readChanges?: (id: number, afterId?: number) => Promise<ChatSessionHistory>
  readExecutionState?: (id: number) => Promise<string | undefined>
  deleteSession: (id: number) => Promise<unknown>
  renameSession: (id: number, title: string) => Promise<unknown>
}

export function useChatSessions(options: {
  historyAccess?: ChatSessionHistoryAccess
  messages: Ref<ChatMessage[]>
  mkid: () => number
  sessionId: Ref<number | null>
  sessions: Ref<ChatSession[]>
  ownerPlatformUserId: Ref<string | null>
  isGroupSession: Ref<boolean>
  resolveSpeaker: (
    role: string,
    platformUserId: string | null | undefined,
    platformUserName: string | null | undefined,
  ) => { role: string; speakerLabel?: string }
  bumpViewGeneration: () => number
  getViewGeneration: () => number
  composerRef: Ref<InstanceType<typeof GuguChatComposer> | null>
  abortCtrl: Ref<AbortController | null>
  streaming: Ref<boolean>
  resumeStream: (id: number) => Promise<void>
  resetSessionTurn: () => void
  clearPendingQueue: (clearOrphanedStorage?: boolean) => void
  restorePendingQueue: (id: number, items?: QueuedMessagePayload[]) => void
  drainPendingQueue: () => Promise<void>
  clearStatus: () => void
  setStatus: (item: ChatStatusItem) => void
  contextCompactingItem: () => ChatStatusItem
  scrollBottom: (force?: boolean) => Promise<void>
  captureScrollAnchor: () => SessionScrollAnchor | null | undefined
  restoreScrollPosition: (anchor: SessionScrollAnchor | null, waitForLayout?: boolean) => Promise<void>
  waitForSessionSettlement: (id: number) => Promise<void>
  shouldFollowBottom: () => boolean
  onHistoryReset?: () => void
  onHistoryLoaded?: (page: { hasMore?: boolean; hasNewer?: boolean; oldestId?: number | null }) => void
  getHistoryPage?: () => { hasMore?: boolean; hasNewer?: boolean; oldestId?: number | null }
  setSessionSettling: (value: boolean) => void
  invalidateSessionList?: () => void
}) {
  const { messages, mkid, sessionId, sessions } = options

  // 切回近期会话时按服务端历史校准内存快照，再恢复阅读位置。只保留少量会话，
  // 排除一次性交互 token；带稳定事件身份的流中消息也缓存，供 resumeStream 接续前恢复画面。
  const sessionSnapshots = new Map<number, CachedSessionSnapshot>()
  const snapshotTtlMs = 5 * 60_000
  const maxSessionSnapshots = 4
  watch(accountBoundaryEpoch, () => sessionSnapshots.clear())

  function disconnectViewStream() {
    const controller = options.abortCtrl.value
    options.abortCtrl.value = null
    options.streaming.value = false
    // 只断开当前视图的订阅，后端运行继续。
    controller?.abort()
  }

  function cacheSessionSnapshot(
    id: number,
    items: ChatMessage[],
    pagination: CachedSessionSnapshot['pagination'],
    scrollAnchor = sessionSnapshots.get(id)?.scrollAnchor ?? null,
  ) {
    const stableMessages = items
      .filter(message => !message.interaction && (message.dbId != null || message._timelineOrder != null))
      // 快照只恢复内容，不继承离开前正在播放的正文和工具动画。
      .map(message => {
        if (message.role === 'tool') return { ...message, _replayedTool: true }
        if (message.role === 'ai' && message.streaming) return { ...message, streaming: false, html: null }
        return { ...message }
      })
    if (!stableMessages.length) return
    sessionSnapshots.delete(id)
    sessionSnapshots.set(id, {
      messages: stableMessages,
      ownerPlatformUserId: options.ownerPlatformUserId.value,
      isGroupSession: options.isGroupSession.value,
      pagination: { ...pagination },
      scrollAnchor,
      accountEpoch: getAccountBoundaryEpoch(),
      savedAt: Date.now(),
    })
    while (sessionSnapshots.size > maxSessionSnapshots) {
      const oldest = sessionSnapshots.keys().next().value
      if (oldest == null) break
      sessionSnapshots.delete(oldest)
    }
  }

  function getCachedSessionSnapshot(id: number) {
    const snapshot = sessionSnapshots.get(id)
    if (!snapshot) return null
    if (snapshot.accountEpoch !== getAccountBoundaryEpoch() || Date.now() - snapshot.savedAt > snapshotTtlMs) {
      sessionSnapshots.delete(id)
      return null
    }
    // Map 的插入顺序作为 LRU 次序。
    sessionSnapshots.delete(id)
    sessionSnapshots.set(id, snapshot)
    return snapshot
  }

  let disposed = false
  let baselinePollTimer: ReturnType<typeof setTimeout> | null = null
  const messageSync = createSessionMessageSynchronizer({
    messages, sessionId, mkid, resolveSpeaker: options.resolveSpeaker, scrollBottom: options.scrollBottom, readChanges: options.historyAccess?.readChanges,
  })

  async function readPlatformHistory(
    access: ChatSessionHistoryAccess, id: number, known: readonly ChatMessage[], current: () => boolean,
  ) {
    const latest = known.reduce((max, message) => Math.max(max, message.dbId ?? 0), 0)
    const first = await access.readHistory(id, undefined)
    const pages = [first]
    let page = first
    let before: number | undefined
    let overlaps = false
    while (current()) {
      overlaps = latest > 0 && page.messages.some(message => message !== null && typeof message === 'object'
        && 'id' in message && typeof message.id === 'number' && message.id <= latest)
      const cursor = page.pagination?.oldestId
      if (!latest || overlaps || !page.pagination?.hasMore || cursor == null) break
      if (before !== undefined && cursor >= before) throw new Error('历史游标未前进')
      before = cursor
      page = await access.readHistory(id, before)
      pages.push(page)
    }
    return { first, pages, overlaps, pagination: page.pagination }
  }

  async function refreshSessionMessages(id: number, restoreInteractions = false) {
    if (restoreInteractions) {
      const generation = options.getViewGeneration()
      const account = getAccountBoundaryEpoch()
      try {
        const data = await (options.historyAccess?.readFirstPage?.(id)
          ?? options.historyAccess?.readHistory(id)
          ?? agentApi.getMessages(id, { restoreInteractions: true }))
        if (sessionId.value !== id || generation !== options.getViewGeneration() || account !== getAccountBoundaryEpoch()) return
        messages.value = mergeSessionMessageDelta(messages.value,
          mapSessionMessageDelta(data, mkid, options.resolveSpeaker).filter(message => message.role === 'interaction'))
      } catch { /* 普通会话恢复时仍可重读确认。 */ }
      return
    }
    if (!options.historyAccess || options.historyAccess.readChanges) return messageSync.refresh(id)
    if (sessionId.value !== id) return
    const generation = options.getViewGeneration()
    const account = getAccountBoundaryEpoch()
    const current = () => sessionId.value === id && options.getViewGeneration() === generation
      && getAccountBoundaryEpoch() === account
    try {
      const { pages, pagination, overlaps } = await readPlatformHistory(options.historyAccess, id, messages.value, current)
      if (!current()) return
      messages.value = mergeSessionMessageDelta(messages.value,
        pages.flatMap(page => mapSessionMessageDelta(page, mkid, options.resolveSpeaker)))
      if (!overlaps) options.onHistoryLoaded?.(pagination || {})
    } catch { /* 下一次运行事件会重新读取会话。 */ }
  }

  // 组件卸载后 tick 不能再起下一轮：仅靠 sessionId/viewGeneration 守卫是
  // 「空转不生效」，定时器本身仍会按 4s 醒一次，属于有界泄漏。
  onScopeDispose(() => {
    disposed = true
    if (baselinePollTimer) clearTimeout(baselinePollTimer)
  })

  /** 轮询基线整理是否结束；结束/切走/超时即收起提示，避免「正在整理上下文」卡在屏幕上。 */
  function pollBaselineDone(id: number, viewGeneration: number) {
    if (baselinePollTimer) clearTimeout(baselinePollTimer)
    const startedAt = Date.now()
    const tick = async () => {
      if (disposed || viewGeneration !== options.getViewGeneration() || sessionId.value !== id) return
      try {
        const executionState = options.historyAccess
          ? await options.historyAccess.readExecutionState?.(id)
          : (await agentApi.getSessionState(String(id))).executionState
        if (disposed || viewGeneration !== options.getViewGeneration() || sessionId.value !== id) return
        if (executionState !== 'baseline_updating') {
          // 整理期间用户可能已发新消息开始新一轮流式：状态指示此时归新流程管，
          // 迟到的轮询结果不能把它误清掉。
          if (!options.streaming.value) {
            options.clearStatus()
            void options.drainPendingQueue().catch(() => {})
          }
          return
        }
      } catch { /* 网络抖动下一轮再试 */ }
      if (disposed) return
      if (Date.now() - startedAt > 5 * 60_000) {
        if (!options.streaming.value) options.clearStatus()
        return
      }
      baselinePollTimer = setTimeout(tick, 4000)
    }
    baselinePollTimer = setTimeout(tick, 4000)
  }

  const webSessions = computed(() => sessions.value.filter(s => !s.source || s.source === 'web'))
  const imSessions = computed(() => sessions.value.filter(s => s.source && s.source !== 'web'))
  const currentSessionTitle = computed(() =>
    !sessionId.value ? i18n.global.t('chatUi.newConversation') : (sessions.value.find(s => s.id === sessionId.value)?.title ?? i18n.global.t('chatUi.conversation'))
  )
  const currentSessionWorkspaceName = computed(() => {
    const session = sessions.value.find(s => s.id === sessionId.value)
    if (sessionId.value && !session) return null
    return session?.workspaceName ?? i18n.global.t('filesUi.personalFiles')
  })
  const currentSessionGoalActive = computed(() =>
    !sessionId.value ? false : Boolean(sessions.value.find(s => s.id === sessionId.value)?.goalActive)
  )
  const currentSessionGoalStatus = computed(() =>
    !sessionId.value ? null : (sessions.value.find(s => s.id === sessionId.value)?.goalStatus ?? null)
  )
  const currentSessionFilesystemAuthorized = computed(() =>
    !sessionId.value ? false : Boolean(sessions.value.find(s => s.id === sessionId.value)?.filesystemAuthorized)
  )
  const currentSessionFilesystemAuthorizationEnabled = computed(() =>
    !sessionId.value ? false : Boolean(sessions.value.find(s => s.id === sessionId.value)?.filesystemAuthorizationEnabled)
  )

  const pendingDeletes = new Map<number, number>()
  const hiddenSessions = new Map<number, number>()
  let loadingView: {
    id: number
    generation: number
    accountEpoch: number
    previous: {
      id: number | null
      messages: ChatMessage[]
      ownerPlatformUserId: string | null
      isGroupSession: boolean
      scrollAnchor: ReturnType<typeof options.captureScrollAnchor>
    }
  } | undefined

  function isSessionHidden(id: number) {
    return hiddenSessions.get(id) === getAccountBoundaryEpoch()
  }

  async function loadSession(id: number, force = false): Promise<SessionLoadOutcome> {
    if (isSessionHidden(id)) return 'unavailable'
    // 刷新恢复时 sessionId 会先从 sessionStorage 恢复；即使 id 相同，消息内存仍是空的，
    // 必须继续请求历史。普通侧栏重复点击仍保持无操作。
    if (!force && id === sessionId.value) {
      await options.waitForSessionSettlement(id)
      return sessionId.value === id ? 'loaded' : 'superseded'
    }
    const accountEpoch = getAccountBoundaryEpoch()
    const pending = loadingView?.generation === options.getViewGeneration() && loadingView.accountEpoch === accountEpoch
      ? loadingView : undefined
    const previous = pending?.previous ?? {
      id: sessionId.value,
      messages: messages.value,
      ownerPlatformUserId: options.ownerPlatformUserId.value,
      isGroupSession: options.isGroupSession.value,
      scrollAnchor: options.captureScrollAnchor(),
    }
    const viewGeneration = options.bumpViewGeneration()
    loadingView = { id, generation: viewGeneration, accountEpoch, previous }
    const { id: previousSessionId, messages: previousMessages, ownerPlatformUserId: previousOwnerPlatformUserId,
      isGroupSession: previousIsGroupSession, scrollAnchor: previousScrollAnchor } = previous
    if (!pending && previousSessionId != null && previousMessages.length) {
      cacheSessionSnapshot(
        previousSessionId,
        previousMessages,
        options.getHistoryPage?.() || sessionSnapshots.get(previousSessionId)?.pagination || {},
        previousScrollAnchor,
      )
    }
    const cachedSnapshot = force ? null : getCachedSessionSnapshot(id)
    let loadingHistory = true
    options.setSessionSettling(true)
    disconnectViewStream()
    // 待发消息按 session_id 归属；切换只更改展示状态，恢复和排水时按目标会话筛选。
    // 先展示目标会话的稳定历史，运行和队列状态仍以本次读取结果为准。
    options.clearStatus()
    messages.value = cachedSnapshot ? [...cachedSnapshot.messages] : []
    sessionId.value = id
    options.ownerPlatformUserId.value = cachedSnapshot?.ownerPlatformUserId ?? null
    options.isGroupSession.value = cachedSnapshot?.isGroupSession ?? (sessions.value.find(session => session.id === id)?.chatType === 'group')
    if (cachedSnapshot) {
      options.onHistoryLoaded?.(cachedSnapshot.pagination)
    } else options.onHistoryReset?.()
    try {
      const platformHistory = options.historyAccess && !options.historyAccess.readFirstPage
        ? await readPlatformHistory(options.historyAccess, id, cachedSnapshot?.messages ?? [],
          () => viewGeneration === options.getViewGeneration() && accountEpoch === getAccountBoundaryEpoch())
        : null
      const data = platformHistory?.first ?? await (options.historyAccess?.readFirstPage?.(id)
        ?? agentApi.getMessages(id, { restoreInteractions: true }))
      const pagination = (platformHistory?.overlaps ? cachedSnapshot?.pagination
        : platformHistory ? platformHistory.pagination : data.pagination) ?? {}
      loadingHistory = false
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'   // 等待期间又切换/新建了会话，丢弃这次结果
      sessionId.value = id
      options.onHistoryLoaded?.(pagination)
      const loadedSession = sessions.value.find(s => s.id === id)
      // 历史接口同时返回服务端生成快照；用它校准侧栏运行态，避免切回时保留
      // 切走前缓存的 isRunning。缓存只用于合并已加载的历史，不能覆盖服务端终态。
      if (loadedSession && typeof data.active === 'boolean') loadedSession.isRunning = data.active
      if (loadedSession && data.session?.workspaceName !== undefined) loadedSession.workspaceName = data.session.workspaceName
      if (loadedSession && data.session?.goalActive !== undefined) loadedSession.goalActive = Boolean(data.session.goalActive)
      if (loadedSession && data.session?.goalStatus !== undefined) loadedSession.goalStatus = data.session.goalStatus
      options.ownerPlatformUserId.value = data.session?.ownerPlatformUserId ?? null
      options.isGroupSession.value = data.session?.chatType === 'group'
      // 历史恢复先清理旧提示，续接流时再决定是否显示生成状态。
      options.clearStatus()
      // 历史首屏和增量刷新共用同一映射，防止同一持久化消息在不同加载路径获得不同身份键。
      const loadedTimelineMessages = (platformHistory?.pages ?? [data])
        .flatMap(page => mapSessionMessageDelta(page, mkid, options.resolveSpeaker))
      // 按稳定身份合并缓存，同时保留之前加载的旧页。
      const restoredKeys = new Set(loadedTimelineMessages.map(item => item._syncKey))
      const cachedMessages = cachedSnapshot?.messages.filter(item =>
        item.role !== 'interaction' || item.interaction?.resolved || restoredKeys.has(item._syncKey),
      ) ?? []
      messages.value = mergeSessionMessageDelta(
        cachedMessages, loadedTimelineMessages,
      )
      cacheSessionSnapshot(id, messages.value, pagination)
      messageSync.setCursor(id, data.pagination?.newestId)
      options.resetSessionTurn()
      await nextTick()
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'
      // 服务端活跃标记是续接的权威状态。历史中存在助手消息不能证明当前 run 已结束
      // （例如 IM run 或多轮工具过程）；/stream 会按稳定事件 ID 重放，完成后由历史收尾。
      const shouldResume = data.active === true
      // 基线整理是持久状态：刷新或切回会话时 SSE 已结束、没有可续看的流，
      // 从会话行状态恢复「正在整理上下文」提示，否则用户看到的就是静默卡死。
      const compacting = !shouldResume && data.executionState === 'baseline_updating'
      if (compacting) options.setStatus(options.contextCompactingItem())
      // 最终历史合并后只定位一次。没有阅读锚点时也必须按最终布局贴底。
      await options.restoreScrollPosition(cachedSnapshot?.scrollAnchor ?? null, true)
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'
      options.setSessionSettling(false)
      options.restorePendingQueue(id, Array.isArray(data.pendingQueue) ? data.pendingQueue : [])
      if (shouldResume) {
        void options.resumeStream(id).then(async () => {
          if (viewGeneration === options.getViewGeneration() && accountEpoch === getAccountBoundaryEpoch()
            && options.shouldFollowBottom()) await options.scrollBottom()
        }).catch(() => {})
      } else if (compacting) {
        pollBaselineDone(id, viewGeneration)
      } else {
        // 刷新前队列可能正好在上一轮结束后尚未排水；没有活跃 SSE 时也要继续接力。
        // 发送错误由 send 自己显示为网络错误；这里避免启动恢复链路产生未处理拒绝。
        void options.drainPendingQueue().catch(() => {})
      }
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'
      return viewGeneration === options.getViewGeneration() ? 'loaded' : 'superseded'
    } catch (error) {
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'
      const status = (error as { status?: number } | undefined)?.status
      const unavailable = status === 403 || status === 404
      if (unavailable) sessionSnapshots.delete(id)
      const restoredSnapshot = unavailable ? null : cachedSnapshot
      if (restoredSnapshot) {
        messages.value = [...restoredSnapshot.messages]
        sessionId.value = id
        options.ownerPlatformUserId.value = restoredSnapshot.ownerPlatformUserId
        options.isGroupSession.value = restoredSnapshot.isGroupSession
        options.onHistoryLoaded?.(restoredSnapshot.pagination)
      } else if (previousSessionId !== null && isSessionHidden(previousSessionId)) {
        sessionId.value = null
        messages.value = []
        options.ownerPlatformUserId.value = null
        options.isGroupSession.value = false
        options.onHistoryReset?.()
      } else {
        messages.value = previousMessages
        sessionId.value = previousSessionId
        options.ownerPlatformUserId.value = previousOwnerPlatformUserId
        options.isGroupSession.value = previousIsGroupSession
        if (previousSessionId != null) {
          options.onHistoryLoaded?.(sessionSnapshots.get(previousSessionId)?.pagination || {})
        }
      }
      await options.restoreScrollPosition(restoredSnapshot ? restoredSnapshot.scrollAnchor : sessionId.value === null ? null : previousScrollAnchor ?? null)
      if (viewGeneration !== options.getViewGeneration() || accountEpoch !== getAccountBoundaryEpoch()) return 'superseded'
      options.setSessionSettling(false)
      return loadingHistory && unavailable ? 'unavailable' : 'failed'
    } finally {
      if (loadingView?.generation === viewGeneration) loadingView = undefined
    }
  }

  function saveCurrentScrollPosition() {
    const id = sessionId.value
    const anchor = options.captureScrollAnchor()
    if (id != null && anchor !== undefined) {
      cacheSessionSnapshot(id, messages.value, options.getHistoryPage?.() || sessionSnapshots.get(id)?.pagination || {}, anchor)
    }
    return anchor
  }

  function currentScrollPosition() {
    const id = sessionId.value
    return id === null ? null : getCachedSessionSnapshot(id)?.scrollAnchor ?? null
  }

  async function newSession() {
    if (sessionId.value != null && messages.value.length) {
      cacheSessionSnapshot(
        sessionId.value,
        messages.value,
        options.getHistoryPage?.() || sessionSnapshots.get(sessionId.value)?.pagination || {},
        options.captureScrollAnchor(),
      )
    }
    options.onHistoryReset?.()
    options.bumpViewGeneration()
    options.setSessionSettling(false)
    disconnectViewStream()
    options.clearPendingQueue(true)   // 新对话不继承任何会话的待发队列
    sessionId.value = null
    messages.value = []        // 大窗「新对话」是干净起手——不放默认问候（问候只在打开小窗时出现）
    options.clearStatus()      // 旧会话残留的思考/工具状态气泡不属于这个空会话，清掉（loadSession 早就有这步，这里之前漏了）
    options.resetSessionTurn()
    await nextTick()
    options.composerRef.value?.focus()
  }

  async function deleteSession(id: number) {
    const target = sessions.value.find(session => session.id === id)
    const epoch = getAccountBoundaryEpoch()
    if (!target || pendingDeletes.get(id) === epoch) return
    const { t } = i18n.global
    pendingDeletes.set(id, epoch)
    try {
      if (!await confirmDialog({
        title: t('chatUi.desktopDeleteTitle'),
        message: t('chatUi.desktopDeleteMessage', { title: target.title || t('chatUi.conversation') }),
        confirmText: t('common.actions.delete'),
        tone: 'danger',
      })) return
      const index = sessions.value.findIndex(session => session.id === id)
      if (disposed || epoch !== getAccountBoundaryEpoch() || index < 0) return
      const removed = sessions.value[index]
      hiddenSessions.set(id, epoch)
      sessions.value = sessions.value.filter(session => session.id !== id)

      const loading = loadingView?.generation === options.getViewGeneration() ? loadingView : undefined
      if (loading?.id === id || (sessionId.value === id && !loading)) {
        void newSession()
      } else if (sessionId.value === id) {
        // 保留已发往其他会话的历史请求，只清除被删除的旧会话身份。
        sessionId.value = null
        options.ownerPlatformUserId.value = null
        options.isGroupSession.value = false
      }
      try {
        if (options.historyAccess) await options.historyAccess.deleteSession(id)
        else await agentApi.deleteSession(String(id))
        if (disposed || epoch !== getAccountBoundaryEpoch()) return
        options.invalidateSessionList?.()
        sessionSnapshots.delete(id)
      } catch {
        if (disposed || epoch !== getAccountBoundaryEpoch()) return
        options.invalidateSessionList?.()
        if (!sessions.value.some(session => session.id === id)) {
          const restored = [...sessions.value]
          restored.splice(index, 0, removed)
          sessions.value = restored
        }
        showAppError(t('chatUi.desktopDeleteFailed'))
      } finally {
        if (hiddenSessions.get(id) === epoch) hiddenSessions.delete(id)
      }
    } finally {
      if (pendingDeletes.get(id) === epoch) pendingDeletes.delete(id)
    }
  }

  async function renameSession(id: number, title: string) {
    const trimmed = title.trim()
    if (!trimmed) return
    const target = sessions.value.find(s => s.id === id)
    if (!target) return
    const prev = target.title
    target.title = trimmed   // 乐观更新：先改本地，输入框/列表立刻显示新标题，不用等接口返回
    try {
      if (options.historyAccess) await options.historyAccess.renameSession(id, trimmed)
      else await agentApi.renameSession(String(id), trimmed)
    } catch {
      target.title = prev   // 失败回滚
    }
  }

  return {
    webSessions, imSessions, currentSessionTitle, currentSessionWorkspaceName, currentSessionGoalActive, currentSessionGoalStatus,
    currentSessionFilesystemAuthorized, currentSessionFilesystemAuthorizationEnabled,
    loadSession, newSession, deleteSession, renameSession, refreshSessionMessages, saveCurrentScrollPosition, currentScrollPosition, isSessionHidden,
  }
}
