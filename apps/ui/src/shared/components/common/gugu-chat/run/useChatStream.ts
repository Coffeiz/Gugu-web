import { localizedToolStatusLabel } from '../messages/messageDisplay'
import { queueGeneratedImageMotion } from '../messages/generatedImageMotion'
import { ref, type Ref } from 'vue'
import { createAgentChatSseDecoder } from '@gugu/core/agent/chat-sse'
import { i18n, translateAgentError } from '@/i18n'
import { agentApi, CLIENT_ID } from '@/services/api'
import { isUnauthorizedResponse } from '@/services/authSession'
import { useLiveStore } from '@/stores/live'
import { playGuguSfx } from '@/services/sfx'
import { showAppError } from '@/composables/core/useAppToast'
import type { ChatMessage, ChatFile, ChatSession, ChatReference, ChatStatusItem } from '../chatTypes'
import { renderMd } from '../messages/markdown'
import { chatHttpStream, type ChatHttpStreamAccess } from './chatHttpStream'
import { FILE_TOOLS, PROJECT_TOOLS, CALENDAR_TOOLS, MCP_TOOLS, MIND_WRITE_TOOLS, SKILL_TOOLS } from '../messages/useChatActions'
import { notifyResourceChanged } from '@/services/resourceRefreshEvents'
import { isMindFileReference, isWorkspaceFileReference } from '@/composables/mind/fileReference'
import type GuguChatComposer from '../composer/GuguChatComposer.vue'
import { useChatQueue, type ChatQueueAccess } from '../queue/useChatQueue'
export type { ChatQueueAccess, QueuedMessage } from '../queue/useChatQueue'
import type { ChatSessionHistory } from '../sessions/useChatSessions'
import {
  mapSessionInteraction,
  mapSessionMessageDelta,
  mergeSessionMessageDelta,
  replaceRunHistory,
} from '../sessions/sessionMessageSync'


const RESUMED_HISTORY_EVENTS = new Set([
  'display_event', 'interaction_required', 'error',
])

function parseOpenItemResult(result: unknown) {
  let value = result
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return null }
  }
  if (!value || typeof value !== 'object') return null
  const { ok, open_in_browser, link } = value as Record<string, unknown>
  if (ok !== true || open_in_browser !== true || typeof link !== 'string') return null
  const match = /^gugu:\/\/open-object\/(file|folder)\/([^\s]+)$/u.exec(link)
  if (!match) return null
  const [kind, id] = [match[1] as 'file' | 'folder', match[2]!]
  if (kind === 'folder' ? !isWorkspaceFileReference(id) : !isMindFileReference(id)) return null
  return { kind, id }
}

function attachPersistedIdentity(
  messages: ChatMessage[], optimistic: ChatMessage, dbId: number, timelineOrder?: number,
): ChatMessage[] {
  const index = messages.findIndex(message => message.id === optimistic.id)
  if (index < 0) {
    optimistic.dbId = dbId
    optimistic._syncKey ||= `message:${dbId}`
    if (timelineOrder != null) optimistic._timelineOrder = timelineOrder
    return messages
  }
  messages[index].dbId = dbId
  messages[index]._syncKey ||= `message:${dbId}`
  if (timelineOrder != null) messages[index]._timelineOrder = timelineOrder
  // History sync may have inserted the persisted copy before SSE delivered identity.
  return mergeSessionMessageDelta(messages, [])
}

/**
 * SSE 收发的唯一状态所有权：streaming、AbortController、生成中消息排队、
 * 当前会话已发轮次（埋点用）。send（POST /chat）和续看 resumeStream
 * （GET .../stream）共用同一套 consumeStream 消费逻辑。
 *
 * 不拥有 messages/sessionId/sessions 本身（由调用方——useChatSession /
 * useChatSessions 传入读写）、也不拥有会话列表刷新的触发时机之外的逻辑。
 *
 * getViewGeneration 是只读依赖：只在切会话时递增，这里只用来判断"写回
 * messages 前，用户是不是还停在发起这次请求时的那个视图"，递增的所有权
 * 在 useChatSessions（loadSession/newSession 才会切视图）。
 */
export interface ChatRunAccess {
  cancel: (id: number, runId: string) => Promise<{ outcome: string }>
  readState: (id: number) => Promise<{ runId?: string; status: string }>
  readHistory: (id: number, before?: number) => Promise<ChatSessionHistory>
  checkSendCredits?: (id: number | null, modelId?: string) => Promise<boolean>
  createSession: (title: string, greeting?: string) => Promise<{ id: number }>
  resume: (id: number, runId: string, signal: AbortSignal) => ReadableStream<Uint8Array>
  send: (input: {
    id: number; text: string; clientMessageId: string; modelId?: string; reasoningEffort?: string
    attachments: ChatFile[]; references: ChatReference[]; queueClaim?: { key: number; token: string }
  }, signal: AbortSignal) => ReadableStream<Uint8Array>
}

export function useChatStream(options: {
  deleteDraftAttachment?: (id: string) => Promise<unknown>
  httpStream?: ChatHttpStreamAccess
  cancelSession?: (id: number) => Promise<{ outcome: string }>
  runAccess?: ChatRunAccess
  queueAccess?: ChatQueueAccess
  messages: Ref<ChatMessage[]>
  mkid: () => number
  now: () => string
  inputText: Ref<string>
  inputReferences: Ref<ChatReference[]>
  sessionId: Ref<number | null>
  sessions: Ref<ChatSession[]>
  getViewGeneration: () => number
  // SSE session_id 落地专用：保留当前输入并把它记为新会话草稿（不是会话切换，
  // 不能走普通 watcher 的「存旧还原新」语义，那会清掉正在输入的文字）
  bindNewSessionId: (id: number) => void
  pendingAtt: Ref<ChatFile[]>
  composerRef: Ref<InstanceType<typeof GuguChatComposer> | null>
  setStatus: (item: ChatStatusItem) => void
  clearStatus: () => void
  thinkingItem: () => ChatStatusItem
  contextCompactingItem: () => ChatStatusItem
  scrollBottom: (force?: boolean) => Promise<void>
  fetchSessions: () => Promise<void>
  updateSidebarRun?: (sessionId: number, runId: string, running: boolean) => void
  syncResumedHistory?: (id: number) => Promise<void>
  refreshAfterTools: (usedTools: Set<string>) => Promise<void>
  playIncomingMessageSfx: (id: number, runId: string) => void
  onQueuePersistenceError?: (error: unknown) => void
  readPendingQueue?: (id: string) => Promise<{ items: import('../chatTypes').QueuedMessagePayload[] }>
  onQueueDispatchError?: (error: unknown) => void
  trackMessageSent?: (turn: number) => void
  onAutomaticModeCommand?: () => Promise<void>
  onOpenItem?: (item: { kind: 'file' | 'folder'; id: string }) => void
}) {
  let clientMessageSequence = 0
  const liveStore = useLiveStore()
  const { messages, mkid, now, sessionId, sessions } = options

  const streaming = ref(false)
  const abortCtrl = ref<AbortController | null>(null)
  // 每条流各自绑定会话 ID，避免切换会话后旧 SSE 的迟到事件覆盖新流归属。
  const runSessionIds = new WeakMap<AbortController, number | null>()
  const runIds = new WeakMap<AbortController, string>()
  const runTerminalControllers = new WeakSet<AbortController>()
  function sessionIdForRun(controller: AbortController): number | null {
    return runSessionIds.has(controller) ? (runSessionIds.get(controller) ?? null) : sessionId.value
  }
  // 停止时不能先 abort SSE：取消终态（tool_done/done）正由这条流返回。
  // AbortController 作为 run 身份，避免切会话后旧流的回调污染新流状态。
  const cancelRequestedControllers = new WeakSet<AbortController>()
  const stopWaitingForSessionId = new WeakSet<AbortController>()
  function requestRunCancellation(id: number, controller: AbortController) {
    if (runTerminalControllers.has(controller) || cancelRequestedControllers.has(controller)) return
    const runId = runIds.get(controller)
    if (options.runAccess && !runId) return
    cancelRequestedControllers.add(controller)
    options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.cancelling') })
    const cancellation = options.runAccess && runId
      ? options.runAccess.cancel(id, runId)
      : (options.cancelSession ?? (sessionId => agentApi.cancelSession(String(sessionId))))(id)
    void cancellation.then(result => {
      if (abortCtrl.value !== controller || runTerminalControllers.has(controller)) return
      if (result.outcome === 'interrupted') {
        runTerminalControllers.add(controller)
        options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.runInterrupted') })
      } else if (result.outcome === 'already_completed') {
        runTerminalControllers.add(controller)
        options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.cancelTooLate') })
        void reconcileStaleStreaming(options.getViewGeneration()).then(reconciled => {
          if (reconciled) void options.fetchSessions()
        })
      }
    }).catch(() => {
      cancelRequestedControllers.delete(controller)
      if (abortCtrl.value === controller && !runTerminalControllers.has(controller)) {
        options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.cancelFailed') })
      }
    })
  }
  function bindRunId(controller: AbortController, id: number, runId: string) {
    runIds.set(controller, runId)
    if (stopWaitingForSessionId.delete(controller)) requestRunCancellation(id, controller)
  }
  const {
    pendingQueue, acknowledgeQueued, enqueue, queueIdentity, isCancelledQueued, queueIdForSession,
    clearPendingQueue, restorePendingQueueForSession, restorePendingQueueForDraft, resolvePendingSession,
    changeQueued, steerQueued, removeQueued, drainPendingQueue, waitForPendingQueueWrites, refreshSessionPendingQueue, finishSteering, acceptSteered, shouldQueueInput,
  } = useChatQueue(options, streaming, () => {
    const controller = abortCtrl.value
    return controller ? runIds.get(controller) : undefined
  }, send)
  let _sessionTurn = 0                      // 当前 session 已发消息轮次（埋点用），切会话由 useChatSessions 调 resetSessionTurn 重置
  function resetSessionTurn() { _sessionTurn = 0 }

  const detachedCancellation = new Set<number>()

  async function cancelWithoutStream(id: number) {
    if (detachedCancellation.has(id)) return
    detachedCancellation.add(id)
    const generation = options.getViewGeneration()
    const ownsView = () => sessionId.value === id && options.getViewGeneration() === generation && !abortCtrl.value
    try {
      if (options.runAccess) {
        const state = await options.runAccess.readState(id)
        if (!ownsView()) return
        if (state.runId && (state.status === 'running' || state.status === 'preparing')) {
          await options.runAccess.cancel(id, state.runId)
        }
      } else {
        const state = await agentApi.getSessionState(String(id))
        if (!ownsView()) return
        if (state.active) await (options.cancelSession ?? (sid => agentApi.cancelSession(String(sid))))(id)
      }
      await options.fetchSessions()
    } catch {
      if (ownsView()) options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.cancelFailed') })
    } finally {
      detachedCancellation.delete(id)
    }
  }

  function stopStreaming() {
    // 停止=取消当前 run；排队中的消息保留，当前流收尾后由 finally 里的
    // drainPendingQueue 立即接续第一条（用户预期：停的是「正在说的这句」，
    // 排队的照样发，而不是一起被丢掉）。终止收口前后端会短暂仍报 active，
    // 排水的 claim 重试负责等它结束。
    const controller = abortCtrl.value
    if (!controller) {
      if (sessionId.value != null) void cancelWithoutStream(sessionId.value)
      return
    }
    if (controller.signal.aborted || runTerminalControllers.has(controller)) return
    const id = sessionIdForRun(controller)
    if (id == null || (options.runAccess && !runIds.has(controller))) {
      // 保留 SSE，等会话和本次运行身份确认后再取消。
      stopWaitingForSessionId.add(controller)
      options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.cancelling') })
      return
    }
    requestRunCancellation(id, controller)
  }

  // 消费一条 SSE 流，把事件渲染进消息列表。send（POST /chat）和续看（GET .../stream）共用。
  // 返回 { aiIdx, usedTools }，供调用方做收尾（首条空回复兜底、刷新视图）。
  async function consumeStream(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    ownerSid: number | null,
    viewGeneration: number,
    onSessionId?: (id: number, timelineOrder: number, userMessageId?: number) => void,
    runController?: AbortController,
    onRunWaiting?: () => void,
  ) {
    const decoder = createAgentChatSseDecoder()
    let aiIdx = -1, aiMessageId: number | null = null, aborted = false, interactionPaused = false
    let sawCancelledTerminal = false
    let receivedTerminal = false
    let backgroundWait = false
    // token 到达速度由 Provider 决定；滚动只是展示副作用，不能让每个 token 等待一次
    // nextTick。按帧合并滚动请求，避免把快速到达的 token 人为变成固定打字速度。
    let streamScrollRaf: number | null = null
    const scheduleStreamScroll = () => {
      if (streamScrollRaf !== null) return
      streamScrollRaf = window.requestAnimationFrame(() => {
        streamScrollRaf = null
        void options.scrollBottom()
      })
    }
    // 多 round 流中 aiIdx 会在 round_start 时归零；它只表示“当前气泡”，不能用来
    // 判断整条流是否已经收到过正文。否则第一轮有回复、第二轮空回合时会误加兜底气泡。
    let receivedAssistantContent = false
    let sid = ownerSid           // 本流归属的会话（新对话在 session_id 事件前为 null）
    let outcomeMessageDbId: number | null = null
    let detached = false         // 一旦用户切到别的会话，本流永久脱离、不再污染当前视图
    const resumedRunId = runController && runIds.get(runController)
    let resumedHistoryReady = Boolean(onSessionId || (resumedRunId && hasRunUserMessage(resumedRunId)))
    const displayedGreeting = ownerSid == null
      ? (messages.value.find(m => m._greeting)?._greetFull || '').trim()
      : ''
    const usedTools = new Set<string>()
    let currentRoundId = ''
    let awaitingProviderRound = ''
    let currentRunId = resumedRunId ?? ''
    let interruptedDelivery: { runId: string; message: string } | undefined
    // 工具消息会随着多轮正文持续排序/插入，不能缓存数组下标；只保存稳定的消息 id，
    // 每次事件到达时重新定位，避免 tool_done 更新到错误的卡片或找不到卡片。
    let timelineOrder = messages.value.reduce(
      (max, message) => Math.max(max, message._timelineOrder ?? 0),
      0,
    )
    const nextTimelineOrder = () => {
      // 跨端用户消息可能在连接建立后才补入；不能沿用连接开始时的旧序号。
      timelineOrder = messages.value.reduce(
        (max, message) => Math.max(max, message._timelineOrder ?? 0), timelineOrder,
      )
      return ++timelineOrder
    }
    const applyRunOutcome = (
      outcome: ChatMessage['runOutcome'],
      targetUserMessageId = outcomeMessageDbId,
    ) => {
      if (!outcome) return false
      const target = messages.value.find(message => message.role === 'user'
        && (targetUserMessageId ? message.dbId === targetUserMessageId : Boolean(outcome.runId && message.runId === outcome.runId)))
      if (!target) return false
      target.runId ??= outcome.runId
      target.runOutcome = outcome
      return true
    }
    const syncAiIndex = () => {
      aiIdx = aiMessageId == null
        ? -1
        : messages.value.findIndex(item => item.id === aiMessageId)
      return aiIdx
    }
    // 当前看的还是本流的会话吗？切走后置 detached（之后切回靠 loadSession 干净重载，不半路重接）
    const live = () => {
      if (detached || viewGeneration !== options.getViewGeneration()) {
        detached = true
        return false
      }
      if (runController && abortCtrl.value !== runController) {
        detached = true
        return false
      }
      if (sessionId.value !== (sid ?? ownerSid)) { detached = true; return false }
      return true
    }

    // 续看时多条历史状态可能分散在不同传输块中，按帧合并后只更新一次列表。
    const replayDelta: ChatMessage[] = []
    let replayFrame: number | null = null
    let replayAiKey: string | undefined
    function flushReplay() {
      if (replayFrame !== null) window.cancelAnimationFrame(replayFrame)
      replayFrame = null
      if (!replayDelta.length) return
      if (live()) {
        const previousId = aiMessageId
        messages.value = mergeSessionMessageDelta(messages.value, replayDelta)
        if (replayAiKey) {
          aiMessageId = messages.value.find(message => message._syncKey === replayAiKey)?.id ?? null
          if (previousId != null && previousId !== aiMessageId) {
            const previous = messages.value.find(message => message.id === previousId)
            if (previous?.streaming) previous.streaming = false
          }
          syncAiIndex()
        }
        scheduleStreamScroll()
      }
      replayDelta.length = 0
      replayAiKey = undefined
    }

    let settledRunId: string | undefined
    let sawStreamError = false
    async function settleHistory() {
      if (!currentRunId || sid == null || currentRunId === settledRunId) return
      const finishingRun = currentRunId
      try {
        const timeline: ChatMessage[] = []
        let beforeId: number | undefined
        const seenCursors = new Set<number>()
        while (true) {
          const snapshot = options.runAccess
            ? await options.runAccess.readHistory(sid, beforeId)
            : await agentApi.getMessages(sid, { runId: finishingRun, limit: 200, ...(beforeId === undefined ? {} : { beforeId }) })
          if (!live()) return
          timeline.push(...mapSessionMessageDelta(snapshot, mkid, role => ({ role: role === 'assistant' ? 'ai' : role })))
          // 桌面历史按消息分页；助手时间线可能比同一运行的用户消息先出现。
          if (!snapshot.pagination?.hasMore || (options.runAccess
            && timeline.some(item => item.role === 'user' && item.runId === finishingRun))) break
          const next = snapshot.pagination.oldestId
          if (typeof next !== 'number' || seenCursors.has(next)) return
          seenCursors.add(next)
          beforeId = next
        }
        if (!timeline.some(item => item.runId === finishingRun)) return
        messages.value = replaceRunHistory(messages.value, timeline, finishingRun)
        settledRunId = finishingRun
      } catch {
        // 保留最后已知展示；重连最新窗口校准会重试，不把传输失败伪装成任务失败。
      }
    }
    try {
      readEvents: while (true) {
        let chunk
        try { chunk = await reader.read() }
        catch (e: any) { if (e?.name === 'AbortError') { aborted = true; break; } throw e }   // 切会话会 abort：优雅收尾，别当网络错
        const { done, value } = chunk
        if (done) break
        for (const raw of decoder.push(value)) {
          let evt; try { evt = JSON.parse(raw) } catch { continue }
          if (!resumedHistoryReady && sid != null && live() && RESUMED_HISTORY_EVENTS.has(evt.type)) {
            // IM 的 running 通知可能早于用户消息提交。等首个可见事件再补取历史，
            // 此时执行器已提交用户消息，重放工具卡才能排在它之后；整条续看只同步一次。
            await options.syncResumedHistory?.(sid)
            resumedHistoryReady = true
          }
          // 这些事件会读写当前时间线，先交付已经收到的历史状态。
          if ((evt.type === 'display_event' && evt.replayed !== true)
            || evt.type === 'done' || evt.type === 'error' || evt.type === 'run_waiting'
            || evt.type === 'interaction_required') flushReplay()
          const eventUserMessageId = Number(evt.user_message_id)
          if (Number.isInteger(eventUserMessageId) && eventUserMessageId > 0) {
            outcomeMessageDbId = eventUserMessageId
          }
          if (evt.type === 'session_id') {
            const acceptedSessionId = Number(evt.session_id)
            if (typeof evt.run_id === 'string' && evt.run_id) currentRunId = evt.run_id
            if (runController) {
              runSessionIds.set(runController, acceptedSessionId)
              if (currentRunId) bindRunId(runController, acceptedSessionId, currentRunId)
            }
            onSessionId?.(acceptedSessionId, (outcomeMessageDbId ?? 0) * 1_000_000,
              outcomeMessageDbId ?? undefined)
            const isNew = sessionId.value !== evt.session_id
            // 仅当用户仍停在本流视图（旧会话或新对话）才把视图切到新 id，否则别抢走用户当前会话。
            // 走 bindNewSessionId：身份落地要保留当前输入并记为新会话草稿（普通赋值
            // 会触发切换 watcher 把输入当「旧会话遗留」还原成空串，正在打的字就丢了）。
            if (viewGeneration === options.getViewGeneration() && sessionId.value === (sid ?? ownerSid)) {
              options.bindNewSessionId(evt.session_id)
            }
            // session_id 同时也是本流排队消息的目标归属。即使用户已切走，仍按本流的
            // 入队代次绑定旧消息；不能把它们交给当前选中的另一个会话。
            resolvePendingSession(evt.session_id, viewGeneration)
            sid = evt.session_id
            if (isNew) await options.fetchSessions()
          } else if (evt.type === 'session_title') {
            const s = sessions.value.find(s => s.id === sid)   // 按本流会话更新标题，与当前视图无关
            if (s) s.title = evt.title
          } else if (evt.type === 'session_goal') {
            const s = sessions.value.find(s => s.id === Number(evt.session_id || sid))
            if (s) {
              s.goalActive = Boolean(evt.active)
              s.goalStatus = evt.status === 'active' || evt.status === 'paused' ? evt.status : null
            }
          } else if (evt.type === 'run_waiting') {
            if (!live()) continue
            awaitingProviderRound = ''
            const reply = messages.value[syncAiIndex()]
            if (reply) reply.streaming = false
            options.clearStatus()
            // 子任务仍在后台运行，保留订阅，同时让输入框可以发送下一条消息。
            streaming.value = false
            onRunWaiting?.()
            void drainPendingQueue().catch(() => {})
          } else if (evt.type === 'round_start') {
            currentRunId = String(evt.core_run_id || evt.run_id || currentRunId)
            currentRoundId = String(evt.round_id || 'round')
            awaitingProviderRound = currentRoundId
            if (live() && sid != null && Array.isArray(evt.steered)) {
              acceptSteered(sid, currentRunId, evt.steered)
            }
            if (runController && sid != null && currentRunId)
              bindRunId(runController, sid, currentRunId)
            if (live() && sid != null) options.updateSidebarRun?.(sid, currentRunId, true)
            if (live() && !(runController && cancelRequestedControllers.has(runController))) {
              streaming.value = true
              setPreparingStatus()
            }
          } else if (evt.type === 'provider_thinking') {
            if (live() && streaming.value && evt.run_id === currentRunId && evt.round_id === awaitingProviderRound
              && awaitingProviderRound && !(runController && cancelRequestedControllers.has(runController))) {
              awaitingProviderRound = ''
              options.setStatus({ kind: 'model', label: options.thinkingItem().label || i18n.global.t('chatUi.modelThinking') })
            }
          } else if (evt.type === '_new_round') {
            // 兼容旧事件：新版 round_start 已先建立身份，旧客户端只看到这里也不会报错。
            currentRunId = String(evt.core_run_id || evt.run_id || currentRunId)
            if (evt.round_id) currentRoundId = String(evt.round_id)
          } else if (evt.type === 'display_event') {
            if (!live()) continue
            const item = evt.item
            if (item.kind === 'context_compacted' && evt.command_reply === true) receivedAssistantContent = true
            currentRunId = item.runId
            currentRoundId = item.roundId
            if (item.kind === 'tool') {
              if (item.roundId === awaitingProviderRound) awaitingProviderRound = ''
              usedTools.add(item.toolName)
              if (evt.replayed !== true) options.setStatus(item.toolStatus === 'running' || item.toolStatus === 'queued'
                ? { kind: 'text', label: localizedToolStatusLabel({
                    name: item.toolName, label: item.toolLabel, custom: item.toolLabelOverride, input: item.toolInput,
                    shellActivity: item.shellActivity, shellDescription: item.shellDescription,
                  }) }
                : { kind: 'text', label: i18n.global.t('chatUi.preparingReply') })
            } else if (item.kind === 'assistant') {
              if (item.roundId === awaitingProviderRound) awaitingProviderRound = ''
              receivedAssistantContent = true
              options.clearStatus()
            }
            const delta = mapSessionMessageDelta({ timelineEvents: [item] }, mkid, role => ({ role }))
            if (evt.replayed === true && delta[0]?.role === 'tool') delta[0]._replayedTool = true
            else if (delta[0]?.role === 'tool') delta[0]._replayedTool = false
            const reply = delta.find(message => message.role === 'ai')
            // 续接先交付已有正文，后续实时事件再从该文本末尾开始逐字显示。
            if (reply?.text) reply.streaming = evt.replayed !== true
            if (evt.replayed !== true && reply?.generatedImageToolCallId && reply.files?.length
              && !messages.value.some(message => message._syncKey === reply._syncKey && message.files?.length)) {
              queueGeneratedImageMotion(reply.files)
            }
            if (evt.replayed === true) {
              replayDelta.push(...delta)
              if (reply) replayAiKey = reply._syncKey
              if (replayFrame === null) replayFrame = window.requestAnimationFrame(flushReplay)
              continue
            }
            messages.value = mergeSessionMessageDelta(messages.value, delta)
            if (item.kind === 'assistant') {
              const previous = messages.value[syncAiIndex()]
              aiMessageId = messages.value.find(message => message._syncKey === `event:${item.eventId}`)?.id ?? null
              if (previous?.streaming && previous.id !== aiMessageId) previous.streaming = false
              syncAiIndex()
              // 后续正文按消息行的实际高度变化维持贴底。
              if (previous?.id !== aiMessageId) scheduleStreamScroll()
            } else {
              scheduleStreamScroll()
            }
          } else if (evt.type === 'tool_done') {
            if (evt.name === 'open_item' && evt.status === 'success') {
              const item = parseOpenItemResult(evt.result)
              if (item && onSessionId && live() && (!evt.origin_client_id || evt.origin_client_id === CLIENT_ID)) options.onOpenItem?.(item)
            }
            if (FILE_TOOLS.has(evt.name)) liveStore.bump('files')
            else if (PROJECT_TOOLS.has(evt.name)) liveStore.bump('projects')
            else if (CALENDAR_TOOLS.has(evt.name)) liveStore.bump('calendar')
            else if (evt.status === 'success' && SKILL_TOOLS.has(evt.name)) notifyResourceChanged('skills')
            else if (MCP_TOOLS.has(evt.name)) notifyResourceChanged('mcp')
            else if (evt.status === 'success' && MIND_WRITE_TOOLS.has(evt.name)) liveStore.bump('mind')
          } else if (evt.type === 'interaction_required') {
            const interactionResolved = evt.resolved === true
            if (!interactionResolved) interactionPaused = true
            const eventSessionId = evt.session_id == null ? null : Number(evt.session_id)
            const interactionBelongsToView = viewGeneration === options.getViewGeneration()
              && (eventSessionId == null
                ? live()
                : eventSessionId === Number(sessionId.value))
            if (interactionBelongsToView && evt.prompt_id && Array.isArray(evt.options)) {
              const promptId = Number(evt.prompt_id)
              const existing = messages.value.find(item =>
                item.role === 'interaction' && item.interaction?.promptId === promptId,
              )
              const card = mapSessionInteraction({
                ...evt,
                // 续看可能重放轮换前的按钮凭据；已经恢复的卡片保留当前凭据。
                options: !interactionResolved && !onSessionId && existing?.interaction ? existing.interaction.options : evt.options,
                run_id: evt.core_run_id || currentRunId || evt.run_id,
                round_id: evt.round_id || currentRoundId,
              }, mkid, existing)
              if (card) {
                card._timelineOrder ??= nextTimelineOrder()
                messages.value = mergeSessionMessageDelta(messages.value, [card])
              }
              if (!card || card.interaction?.resolved) continue
              if (live() && sid != null) options.updateSidebarRun?.(sid, String(evt.core_run_id || currentRunId || evt.run_id || ''), false)
              options.setStatus({
                kind: 'text',
                label: evt.task_paused
                  ? i18n.global.t('chatUi.taskPausedWaiting')
                  : i18n.global.t('chatUi.waitingConfirmation'),
              })
              await options.scrollBottom()
            }
          } else if (evt.type === '_context_compaction') {
            // 自动压缩可能需要等待 provider；单独显示状态，避免用户把这段等待误认为卡死。
            if (live()) {
              const phase = String(evt.phase || '')
              if (phase === 'started') {
                options.setStatus(options.contextCompactingItem())
              } else if (phase === 'completed' || evt.applied === true) {
                setPreparingStatus()
              }
            }
          } else if (evt.type === 'retry') {
            // 模型瞬时空峰自动重试：状态行就地显示进度，拿到首个 token 即被 clearStatus 收起
            if (live()) {
              options.setStatus({
                kind: 'text',
                label: evt.recovering === true ? i18n.global.t('chatUi.streamRecovery') : i18n.global.t('chatUi.retrying', {
                  n: Number(evt.attempt) || 0,
                  max: Number(evt.max_retries) || 0,
                  seconds: Number(evt.next_retry_in) || 0,
                }),
              })
              await options.scrollBottom()
            }
          } else if (evt.type === 'notice') {
            if (live() && typeof evt.message === 'string' && evt.message.trim()) {
              options.setStatus({ kind: 'text', label: evt.message })
            }
          } else if (evt.type === 'done') {
            if (sid != null && receivedAssistantContent && !sawStreamError && !interactionPaused &&
              !evt.cancelled && !evt.background_wait && !evt.waiting_for_interaction && !evt.command_reply)
              options.playIncomingMessageSfx(sid, String(evt.core_run_id || evt.run_id || currentRunId || ''))
            if (evt.command_reply === true) receivedAssistantContent = true
            backgroundWait = evt.background_wait === true
            // 等待确认只结束本次观察；运行内的展示还未写入终态历史。
            if (evt.waiting_for_interaction === true) {
              interactionPaused = true
              continue
            }
            currentRunId = String(evt.core_run_id || evt.run_id || currentRunId || '')
            if (!backgroundWait) finishSteering(sid, currentRunId, live())
            receivedTerminal = true
            if (runController) runTerminalControllers.add(runController)
            if (sid != null) options.updateSidebarRun?.(sid, currentRunId, false)
            // 会话列表的运行态由独立的用户级 live 事件刷新；若该瞬时通知丢失，
            // 当前流仍能收到终态，借此重新读取服务端快照，避免侧栏标题动画残留。
            void options.fetchSessions()
            if (live()) {
              if (evt.cancelled) {
                sawCancelledTerminal = true
                options.setStatus({ kind: 'text', label: i18n.global.t(evt.remote_status_unknown
                  ? 'chatUi.cancelRemoteUnknown'
                  : 'chatUi.runInterrupted') })
              } else options.clearStatus()
              // 取消收尾兜底：任何路径漏发个别 tool_done 终态时，把仍在转圈的
              // 工具气泡统一翻成「已停止」，不允许出现永久「进行中」。
              if (evt.cancelled) {
                aborted = true // 取消是正常终态，不应再补「没有收到回复」兜底气泡。
                applyRunOutcome(evt.run_outcome || {
                  status: 'interrupted', runId: currentRunId,
                }, Number.isInteger(eventUserMessageId) && eventUserMessageId > 0
                  ? eventUserMessageId
                  : undefined)
                for (const item of messages.value.filter(message => message.runId === currentRunId)) {
                  if (item?.role === 'tool' && (item.toolStatus === 'queued' || item.toolStatus === 'running' || item.toolStatus === 'waiting')) {
                    item.toolStatus = 'cancelled'
                  }
                }
              }
            }
            // 终态之后不再等传输关闭，也不处理重复终态。
            void reader.cancel().catch(() => {})
            break readEvents
          } else if (evt.type === 'error') {
            // 失败流也可能先于/替代 completed live 通知结束；刷新列表以收敛运行态。
            void options.fetchSessions()
            if (live()) {
              if (onSessionId && options.runAccess && currentRunId && evt.delivery_interrupted === true) {
                interruptedDelivery = { runId: currentRunId, message: evt.message }
                continue
              }
              sawStreamError = true
              awaitingProviderRound = ''
              options.clearStatus()
              playGuguSfx('error')
              if (evt.run_outcome && typeof evt.run_outcome === 'object') {
                const outcome = evt.run_outcome as NonNullable<ChatMessage['runOutcome']>
                const applied = applyRunOutcome(
                  outcome,
                  Number.isInteger(eventUserMessageId) && eventUserMessageId > 0
                    ? eventUserMessageId
                    : undefined,
                )
                if (applied) {
                  await options.scrollBottom()
                  continue
                }
                if (outcome.errorCode === 'insufficient_credits') {
                  messages.value.push({ id: mkid(), role: 'ai', text: '', time: '', runId: outcome.runId, runOutcome: outcome })
                  await options.scrollBottom()
                  continue
                }
              }
              const messageKey = typeof evt.message_key === 'string' ? evt.message_key : ''
              const params = (evt.message_params && typeof evt.message_params === 'object')
                ? { ...evt.message_params }
                : undefined
              const errorText = messageKey
                ? translateAgentError(messageKey, params)
                : (evt.message || evt.detail || i18n.global.t('chatUi.genericError'))
              messages.value.push({ id: mkid(), role: 'ai', text: errorText, time: now() })
              aiMessageId = messages.value[messages.value.length - 1]?.id ?? null
              syncAiIndex()
              await options.scrollBottom()
            }
          }
        }
      }
      flushReplay()
      if (sawStreamError && !receivedTerminal && live()) await settleHistory()
    } finally {
      flushReplay()
      reader.releaseLock()
      if (streamScrollRaf !== null) {
        window.cancelAnimationFrame(streamScrollRaf)
        streamScrollRaf = null
      }
      syncAiIndex()
      if (!detached && viewGeneration === options.getViewGeneration() && aiIdx !== -1 && messages.value[aiIdx]) {
        const m = messages.value[aiIdx]
        // 新会话打开时默认问候已经展示在列表里。若模型仍原样复述，
        // 丢掉这条重复流，只保留原来的问候气泡，避免用户看到两条相同回复。
        const duplicateGreeting = Boolean(displayedGreeting && !m.files?.length && m.text.trim() === displayedGreeting)
        m.streaming = false
        m.html = renderMd(m.text)
        if (duplicateGreeting || (!m.text?.trim() && !m.files?.length)) {
          messages.value.splice(aiIdx, 1)
          aiMessageId = null
          aiIdx = -1
        }
      }
    }
    if (receivedTerminal && live()) {
      // 正文已经结束流式渲染。历史回填可以继续，输入区无需等待。
      if (runController) streaming.value = false
      if (currentRunId && sid != null) await settleHistory()
      else if (options.runAccess && sid != null) await options.syncResumedHistory?.(sid)
    }
    return { aiIdx, usedTools, detached, sid, aborted, interactionPaused, receivedAssistantContent, sawStreamError, backgroundWait,
      cancelledTerminal: sawCancelledTerminal, interruptedDelivery }
  }

  function setPreparingStatus() {
    options.setStatus({ kind: 'text', label: i18n.global.t('chatUi.preparingReply') })
  }

  function hasRunUserMessage(runId: string) {
    return messages.value.some(message => message.role === 'user' && message.runId === runId)
  }

  // 续看：打开会话时若它正在生成（messages 接口返回 active），重连看后端跑完。
  async function resumeStream(id: number, runId?: string) {
    if (abortCtrl.value && (!runId || runIds.get(abortCtrl.value) === runId)) return
    if (sessionId.value !== id) return
    // 已确认时旧流可能仍在结束等待态。切换订阅不取消后端运行。
    if (runId) abortCtrl.value?.abort()
    const viewGeneration = options.getViewGeneration()
    const controller = new AbortController()
    runSessionIds.set(controller, id)
    if (runId) runIds.set(controller, runId)
    abortCtrl.value = controller             // 让下次切会话能 abort 掉这条续看
    streaming.value = true; options.clearStatus()
    let cancelledTerminal = false
    try {
      if (runId && !hasRunUserMessage(runId)) await options.syncResumedHistory?.(id)
      if (viewGeneration !== options.getViewGeneration() || sessionId.value !== id || abortCtrl.value !== controller
        || controller.signal.aborted) return
      setPreparingStatus()
      let body: ReadableStream<Uint8Array>
      let activeRunId = runId
      if (options.runAccess) {
        if (!activeRunId) {
          const state = await options.runAccess.readState(id)
          if (!state.runId || ['completed', 'failed', 'cancelled'].includes(state.status)) return
          activeRunId = state.runId
        }
        controller.signal.throwIfAborted()
        bindRunId(controller, id, activeRunId)
        body = options.runAccess.resume(id, activeRunId, controller.signal)
      } else {
        const res = await (options.httpStream ?? chatHttpStream).resume(id, runId, controller.signal)
        if (isUnauthorizedResponse(res)) return
        if (!res.ok || !res.body) return
        body = res.body
      }
      const r = await consumeStream(body.getReader(), id, viewGeneration, undefined, controller)
      cancelledTerminal = r.cancelledTerminal
      options.refreshAfterTools(r.usedTools)
    } catch { /* 续看失败/被切走中断都不打扰 */ }
    finally {
      const ownsResumedView = viewGeneration === options.getViewGeneration()
        && sessionId.value === id && abortCtrl.value === controller
      // 仍停在本会话才收尾全局指示，避免切走后清掉新会话续看的状态
      if (ownsResumedView) {
        if (!cancelledTerminal) options.clearStatus()
        streaming.value = false
        abortCtrl.value = null
        if (cancelledTerminal) {
          window.setTimeout(() => {
            if (!streaming.value && abortCtrl.value === null) options.clearStatus()
          }, 2400)
        }
      }
      // 续看期间排队的消息必须在这里接续发送：之前漏了这一步，续看流结束后
      // 队列永远无人消费，排队的消息显示着「已发出」却从未 POST（2026-09-11 修复）。
      if (ownsResumedView) await drainPendingQueue()
    }
  }

  // 后端重启、SSE 断开或 Redis 活跃快照过期后，浏览器可能还保留本地 streaming=true。
  // 这种状态不能把新消息永久塞进 pendingQueue；只有明确读到服务端已无活跃生成时才复位，
  // 查询失败则保留原状态，避免 Redis 短暂不可用时与正在运行的任务并发。
  async function reconcileStaleStreaming(expectedViewGeneration: number): Promise<boolean> {
    if (!streaming.value) return false
    const controller = abortCtrl.value
    const runId = controller && runIds.get(controller)
    // 桌面尚未收到运行回执时，读到空闲也可能只是发送还未被接收。
    if (options.runAccess && controller && !runId) return false
    const sid = controller ? sessionIdForRun(controller) : sessionId.value
    if (sid == null) return false
    try {
      const state = options.runAccess
        ? await options.runAccess.readState(sid).then(result => ({
            active: !['idle', 'completed', 'failed', 'cancelled', 'startup_failed', 'unknown'].includes(result.status),
          }))
        : await agentApi.getSessionState(String(sid))
      if (expectedViewGeneration !== options.getViewGeneration()) return false
      if (abortCtrl.value !== controller || (controller && runIds.get(controller) !== runId)) return false
      if ((controller ? sessionIdForRun(controller) : sessionId.value) !== sid) return false
      if (state.active !== false) return false
      if (runId) options.updateSidebarRun?.(sid, runId, false)
      controller?.abort()
      abortCtrl.value = null
      options.clearStatus()
      streaming.value = false
      return true
    } catch {
      // 状态查询失败时不擅自放行，等待现有流或用户重试。
    }
    return false
  }

  async function dispatchQueuedInBackground(
    text: string,
    attachments: ChatFile[],
    references: ChatReference[],
    sessionId: number,
    itemKey: number,
    queueId: string,
    claimToken: string | null,
    clientMessageId: string,
    modelId: string | undefined,
  ) {
    const reasoningEffort = options.composerRef.value?.effortFor?.(sessionId, modelId)
    let stream: ReadableStream<Uint8Array>
    if (options.runAccess) {
      stream = options.runAccess.send({ id: sessionId, text, clientMessageId, modelId, reasoningEffort, attachments, references,
        ...(claimToken ? { queueClaim: { key: itemKey, token: claimToken } } : {}),
      }, new AbortController().signal)
    } else {
      const res = await (options.httpStream ?? chatHttpStream).send({
        text, clientMessageId, sessionId, queueId, itemKey, claimToken, attachments, references, reasoningEffort,
      })
      if (isUnauthorizedResponse(res)) return
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (!res.body) throw new Error('empty response body')
      stream = res.body
    }
    const reader = stream.getReader()
    const decoder = createAgentChatSseDecoder()
    const identity = queueIdentity({ queueId, key: itemKey })
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        for (const raw of decoder.push(chunk.value)) {
          let event
          try { event = JSON.parse(raw) } catch { continue }
          if (event?.type === 'session_id' && event.session_id === sessionId
            && (event.client_message_id === clientMessageId || (!options.runAccess && event.client_message_id == null))) {
            acknowledgeQueued(identity)
          }
        }
      }
    } finally { reader.releaseLock() }
  }

  let checkingSendCredits = false

  async function send(
    forcedText?: string | { retry: ChatMessage } | { steer: true },
    forcedAttachments?: ChatFile[],
    forcedReferences?: ChatReference[],
    queuedItemKey?: number,
    queuedViewGeneration?: number,
    queuedSessionId?: number | null,
    queuedQueueId?: string,
    queuedClaimToken?: string | null,
    queuedModelId?: string,
    onRunWaiting?: () => void,
  ) {
    const viewGeneration = queuedViewGeneration ?? options.getViewGeneration()
    const isQueuedDispatch = queuedItemKey !== undefined
    const targetSessionId = isQueuedDispatch ? (queuedSessionId ?? null) : sessionId.value
    const steerController = typeof forcedText === 'object' && 'steer' in forcedText ? abortCtrl.value : null
    const selection = options.composerRef.value?.pendingModelSelection()
    if (selection) {
      const saved = await selection
      if (!isQueuedDispatch && (!saved || viewGeneration !== options.getViewGeneration())) return
    }
    const draftModelId = targetSessionId == null ? options.composerRef.value?.draftModelId?.() : undefined
    const reasoningEffort = options.composerRef.value?.effortFor?.(targetSessionId, queuedModelId)
    const saveEfforts = targetSessionId == null ? options.composerRef.value?.captureDraft?.() : undefined
    const modelId = queuedModelId
    const queueId = queuedQueueId || queueIdForSession(targetSessionId)
    const queuedIdentity = queuedItemKey !== undefined ? `${queueId}:${queuedItemKey}` : ''
    const invocationIsCurrent = () => viewGeneration === options.getViewGeneration()
    const queuedItemIsCurrent = () => {
      if (queuedItemKey === undefined) return true
      return !isCancelledQueued(queuedIdentity)
        && (targetSessionId != null || invocationIsCurrent())
    }
    const mayContinue = () => (isQueuedDispatch || invocationIsCurrent()) && queuedItemIsCurrent()

    // 重试创建新消息，但不读取或清空正在编辑的草稿。
    const retry = typeof forcedText === 'object' && 'retry' in forcedText ? forcedText.retry : undefined
    const fromInput = typeof forcedText !== 'string'
    let optimisticUserMessage: ChatMessage | null = null
    const text = (typeof forcedText === 'string' ? forcedText : retry?.text ?? options.inputText.value).trim()
    const atts = retry ? (retry.files ?? []) : fromInput ? options.pendingAtt.value.slice() : (forcedAttachments ?? [])
    const refs = retry ? (retry.references ?? []) : fromInput ? options.inputReferences.value.slice() : (forcedReferences ?? [])
    if (!text && !atts.length && !(options.runAccess && refs.length)) return
    clientMessageSequence += 1
    const runAccess = options.runAccess
    const clientMessageId = runAccess ? crypto.randomUUID() : `${CLIENT_ID}:${Date.now().toString(36)}:${clientMessageSequence.toString(36)}`
    const sentAt = new Date().toISOString()
    // 队列消息目标会话与当前视图不同：仍把原始 session_id 发给后端，但不接管
    // 当前会话的 streaming/status/messages 状态。回复已落库，切回目标会话即可恢复。
    if (isQueuedDispatch && targetSessionId != null && targetSessionId !== sessionId.value) {
      if (isCancelledQueued(queuedIdentity)) return
      await dispatchQueuedInBackground(text, atts, refs, targetSessionId, queuedItemKey!, queueId, queuedClaimToken ?? null, clientMessageId, modelId)
      return
    }
    // 草稿尚未拿到真实 session_id 时不能脱离当前草稿发送，否则后端会创建/选中错误会话。
    if (isQueuedDispatch && targetSessionId == null && !invocationIsCurrent()) return
    // 已认领的队列项需要先校准本地流状态。新消息先入队，再后台校准。
    if (!fromInput && streaming.value) {
      await reconcileStaleStreaming(viewGeneration)
      if (isQueuedDispatch && targetSessionId != null && targetSessionId !== sessionId.value) {
        if (!isCancelledQueued(queuedIdentity)) {
          await dispatchQueuedInBackground(text, atts, refs, targetSessionId, queuedItemKey!, queueId, queuedClaimToken ?? null, clientMessageId, modelId)
        }
        return
      }
      if (!mayContinue()) return
    }
    // IM 或其他客户端发起的 Run 可能已在会话列表标记运行中，但本页尚未订阅回复流。
    const shouldQueue = shouldQueueInput(fromInput)
    if (retry && shouldQueue) return
    // 本机已有零余额结果时，在清除草稿或启动 Run 前完成检查。
    // 本机控制命令继续走原入口，正常模型请求由服务端做最终校验。
    const localCommand = /^\/new\s*$/i.test(text) || (!atts.length && !refs.length && /^\/workspace(?:\s|$)/i.test(text))
    if (fromInput && !shouldQueue && runAccess?.checkSendCredits && !localCommand) {
      if (checkingSendCredits) return
      checkingSendCredits = true
      let blocked = false
      try { blocked = await runAccess.checkSendCredits(targetSessionId, draftModelId === 'platform' ? undefined : draftModelId) }
      catch { /* 旧桌面桥接及未知状态交给网关校验。 */ }
      finally { checkingSendCredits = false }
      if (!mayContinue() || (retry && shouldQueueInput(true))) return
      if (!retry && (options.inputText.value.trim() !== text
        || options.pendingAtt.value.length !== atts.length || options.pendingAtt.value.some((value, index) => value !== atts[index])
        || options.inputReferences.value.length !== refs.length || options.inputReferences.value.some((value, index) => value !== refs[index]))) return
      if (blocked) {
        showAppError(i18n.global.t('auth.insufficientCredits'))
        return
      }
    }
    if (fromInput) {
      const isNewCommand = /^\/new\s*$/i.test(text)
      _sessionTurn++
      if (isNewCommand && !shouldQueue) {
        // /new 本身是控制命令，不成为新上下文的一部分；后端也会删除它的持久消息。
        messages.value = []
      } else if (!shouldQueue) {
        optimisticUserMessage = { id: mkid(), role: 'user', text, time: now(),
          clientMessageId, _syncKey: `client:${clientMessageId}`,
          // 首条用户消息的本地时间早于服务端保存问候的时间，等历史回填后再参与时间排序。
          _createdAt: targetSessionId == null && messages.value[0]?._greeting ? undefined : sentAt,
          references: refs.length ? refs : undefined,
          files: atts.length ? atts.map(a => ({ name: a.name, ext: a.ext, size_bytes: a.size, attach_id: a.attach_id, kind: a.kind, duration: a.duration, upload: true, _thumbUrl: a._thumbUrl, img_width: a.img_width, img_height: a.img_height })) : undefined }
        messages.value.push(optimisticUserMessage)
      }
      if (!retry) {
        options.inputText.value = ''
        options.inputReferences.value = []
        options.pendingAtt.value = []
      }
      options.trackMessageSent?.(_sessionTurn)
    }
    if (shouldQueue) {
      if (queuedItemKey !== undefined) return
      const queued = enqueue(text, atts, refs, modelId, viewGeneration, fromInput, mayContinue,
        () => !!steerController && steerController === abortCtrl.value && !steerController.signal.aborted && !runTerminalControllers.has(steerController))
      if (streaming.value) {
        const reconciled = await reconcileStaleStreaming(viewGeneration)
        await queued
        if (reconciled && mayContinue()) void drainPendingQueue().catch(() => {})
      } else await queued
      return
    }

    const previousQuestions = new Set(messages.value.flatMap(message => {
      const prompt = message.role === 'interaction' ? message.interaction : undefined
      return prompt?.kind === 'question' && !prompt.resolved && !prompt.delegated ? [prompt.promptId] : []
    }))

    // 发送新消息只切换订阅，旧 Run 由宿主继续等待和接收结果。
    abortCtrl.value?.abort()
    streaming.value = true; options.clearStatus(); setPreparingStatus()
    const requestController = new AbortController()
    abortCtrl.value = requestController
    // 用户气泡与准备状态在同一次渲染中出现，再按完整布局滚动到底。
    await options.scrollBottom(fromInput)
    // scrollBottom 等待期间切走了：队列请求继续按队列项的目标会话后台发送，
    // 普通输入则停止；不能醒来后读取新 sessionId 并错投。
    if (!mayContinue() || (isQueuedDispatch && targetSessionId != null && targetSessionId !== sessionId.value)) {
      if (isQueuedDispatch && targetSessionId != null && !isCancelledQueued(queuedIdentity)) {
        // 会话切换方已接管全局 UI 状态；这里只释放仍指向旧请求的控制器引用。
        if (abortCtrl.value === requestController) abortCtrl.value = null
        await dispatchQueuedInBackground(text, atts, refs, targetSessionId, queuedItemKey!, queueId, queuedClaimToken ?? null, clientMessageId, modelId)
        return
      }
      if (invocationIsCurrent() && abortCtrl.value === requestController) {
        streaming.value = false
        abortCtrl.value = null
        options.clearStatus()
      }
      return
    }
    let ownerSid = targetSessionId   // 队列项显式归属的 session；普通发送取当前会话
    runSessionIds.set(requestController, ownerSid)
    let resolvedSid = ownerSid         // 流里 session_id 事件后回填成真实 id
    let cancelledTerminal = false
    let aiIdx = -1
    const usedTools = new Set<string>()

    // 新会话且当前显示着默认问候 → 把问候随首条消息带给后端，落为本会话首条 assistant 消息，
    // 这样咕咕回复时能看到「自己已经打过招呼」，不会把用户对问候的回复当成对话刚开始。
    const _g0 = messages.value[0]
    const greetingForSession = (ownerSid == null && _g0?._greeting) ? (_g0._greetFull || _g0.text || '') : ''

    let serviceUnavailable = false
    let httpFailureMessage: string | undefined
    let interruptedDelivery: Awaited<ReturnType<typeof consumeStream>>['interruptedDelivery']
    try {
      let streamBody: ReadableStream<Uint8Array>
      if (runAccess) {
        if (ownerSid == null) {
          const title = text.slice(0, 48) || i18n.global.t('chatUi.newConversation')
          const created = await runAccess.createSession(title, greetingForSession || undefined)
          ownerSid = created.id
          saveEfforts?.(ownerSid)
          if (draftModelId) await options.composerRef.value?.saveDraftModel?.(created.id, draftModelId)
          if (viewGeneration === options.getViewGeneration() && sessionId.value == null) options.bindNewSessionId(created.id)
          await options.fetchSessions()
        }
        if (ownerSid == null) throw new Error('会话创建失败')
        runSessionIds.set(requestController, ownerSid)
        streamBody = runAccess.send({
          id: ownerSid, text, clientMessageId, modelId, reasoningEffort, attachments: atts, references: refs,
          ...(queuedItemKey !== undefined && queuedClaimToken ? { queueClaim: { key: queuedItemKey, token: queuedClaimToken } } : {}),
        }, requestController.signal)
      } else {
        const res = await (options.httpStream ?? chatHttpStream).send({
          text, clientMessageId, sessionId: ownerSid, reasoningEffort, queueId, itemKey: queuedItemKey,
          claimToken: queuedClaimToken, attachments: atts, references: refs,
          greeting: greetingForSession,
          ...(draftModelId ? { credentialId: draftModelId === 'platform' ? null : draftModelId.startsWith('preset:') ? draftModelId : Number(draftModelId) } : {}),
        }, requestController.signal)
        if (isUnauthorizedResponse(res)) return
        serviceUnavailable = res.status === 502 || res.status === 503 || res.status === 504
        if (!res.ok) {
          const payload = await res.json().catch(() => null)
          httpFailureMessage = typeof payload?.detail === 'string' && payload.detail.trim()
            ? payload.detail
            : i18n.global.t('errors.http', { status: res.status })
          throw new Error(httpFailureMessage)
        }
        if (!res.body) throw new Error('empty response body')
        streamBody = res.body
      }

      resolvedSid = ownerSid
      const r = await consumeStream(streamBody.getReader(), ownerSid, viewGeneration, (_acceptedSessionId, timelineOrder, userMessageId) => {
        if (!runAccess) saveEfforts?.(_acceptedSessionId)
        if (userMessageId && _acceptedSessionId === sessionId.value
          && viewGeneration === options.getViewGeneration() && previousQuestions.size) {
          // 正文已被宿主接收，收起发送前的问答表单，保留本轮新问题和历史结果。
          messages.value = messages.value.filter(message => message.role !== 'interaction'
            || !message.interaction || message.interaction.resolved
            || !previousQuestions.has(message.interaction.promptId))
        }
        if (optimisticUserMessage && userMessageId) {
          // 用响应式代理补稳定身份，并折叠历史同步可能已插入的竞态副本。
          messages.value = attachPersistedIdentity(
            messages.value, optimisticUserMessage, userMessageId, timelineOrder,
          )
        }
        runSessionIds.set(requestController, _acceptedSessionId)
        if (!runAccess && stopWaitingForSessionId.delete(requestController))
          requestRunCancellation(_acceptedSessionId, requestController)
        if (queuedItemKey === undefined) return
        acknowledgeQueued(queuedIdentity)
        if (ownerSid !== sessionId.value || viewGeneration !== options.getViewGeneration()) return
        optimisticUserMessage = {
          id: mkid(), role: 'user', text, time: now(),
          clientMessageId, _syncKey: `client:${clientMessageId}`,
          dbId: userMessageId,
          _createdAt: sentAt,
          references: refs.length ? refs : undefined,
          files: atts.length ? atts.map(a => ({ name: a.name, ext: a.ext, size_bytes: a.size, attach_id: a.attach_id, kind: a.kind, duration: a.duration, upload: true, _thumbUrl: a._thumbUrl, img_width: a.img_width, img_height: a.img_height })) : undefined,
          _timelineOrder: timelineOrder,
        }
        messages.value.push(optimisticUserMessage)
      }, requestController, onRunWaiting)
      resolvedSid = r.sid
      // session_id 事件可能在浏览器切换/重连的边界丢失；流本身已经返回真实
      // id，补回会话身份并迁移仍带草稿归属的队列项。
      if (viewGeneration === options.getViewGeneration() && sessionId.value == null && r.sid != null) {
        sessionId.value = r.sid
      }
      if (r.sid != null) resolvePendingSession(r.sid, viewGeneration)
      aiIdx = r.aiIdx
      cancelledTerminal = r.cancelledTerminal
      interruptedDelivery = r.interruptedDelivery
      r.usedTools.forEach(t => usedTools.add(t))
      // 用户中途切走了 → 别把兜底气泡塞进当前别的会话视图（回复已在后端，切回会重载）
      if (viewGeneration === options.getViewGeneration() && sessionId.value === resolvedSid
        && abortCtrl.value === requestController
        && !interruptedDelivery && aiIdx === -1 && !r.receivedAssistantContent && !r.sawStreamError
        && !r.detached && !r.aborted && !r.interactionPaused && !r.backgroundWait) {
        messages.value.push({ id: mkid(), role: 'ai', text: i18n.global.t('chatUi.noReply'), time: now() })
        await options.scrollBottom()
      }
    } catch (e: any) {
      if (e?.name !== 'AbortError' && viewGeneration === options.getViewGeneration()
        && sessionId.value === resolvedSid && abortCtrl.value === requestController) {
        if (runAccess && resolvedSid != null) await options.syncResumedHistory?.(resolvedSid)
        options.clearStatus()
        if (serviceUnavailable) {
          if (optimisticUserMessage) {
            const message = messages.value.find(item => item.id === optimisticUserMessage?.id)
            if (message) message.runOutcome = { status: 'failed' }
          }
          showAppError(i18n.global.t('chatUi.serviceUnavailable'))
        } else if (httpFailureMessage && optimisticUserMessage) {
          const message = messages.value.find(item => item.id === optimisticUserMessage?.id)
          if (message) message.runOutcome = { status: 'failed', message: httpFailureMessage }
          else showAppError(httpFailureMessage)
        } else if (!optimisticUserMessage || !messages.value.some(item =>
          (item.id === optimisticUserMessage?.id || (item.dbId != null && item.dbId === optimisticUserMessage?.dbId)) && item.runOutcome
        )) {
          messages.value.push({ id: mkid(), role: 'ai', text: i18n.global.t('chatUi.networkError'), time: now() })
        }
        await options.scrollBottom()
      }
      // 发送失败时清理本次带的草稿附件（best-effort，只是降低草稿孤儿产生速度的优化，
      // 不是主清理机制——后端只在附件仍是草稿态时才真的删，消息其实已经发送成功、
      // 只是这次响应丢失/超时的情况会被后端拒绝，不会误删，见 PRD-STORAGE-1）
      if (e?.name !== 'AbortError' && queuedItemKey === undefined && atts.length) {
        for (const attachment of atts) {
          if (!attachment.attach_id) continue
          const deleteDraft = options.deleteDraftAttachment ?? agentApi.deleteDraftAttachment
          void deleteDraft(attachment.attach_id).catch(() => {})
        }
      }
    } finally {
      // 仍停在本次发送的会话才收尾全局状态；切走后这些状态归新会话的续看流管，别清掉
      let releasedOwnController = false
      const ownsCurrentView = () => viewGeneration === options.getViewGeneration()
        && sessionId.value === resolvedSid
        && (abortCtrl.value === requestController || (releasedOwnController && abortCtrl.value === null))
      if (ownsCurrentView()) {
        // 流式结束：把该条 AI 消息标记为非流式，触发 markdown 渲染（流式中按纯文本显示，避免半截表格/代码块闪烁）
        if (aiIdx !== -1 && messages.value[aiIdx]) messages.value[aiIdx].streaming = false
        if (!cancelledTerminal) options.clearStatus()
        streaming.value = false
        if (abortCtrl.value === requestController) {
          abortCtrl.value = null
          releasedOwnController = true
        }
        if (cancelledTerminal) {
          window.setTimeout(() => {
            if (!streaming.value && abortCtrl.value === null) options.clearStatus()
          }, 2400)
        }
        // markdown 重渲染后内容变高，MutationObserver 此时已因 streaming=false 停止跟随，
        // 需在 nextTick 后再滚一次，否则底部时间戳会被截掉
        await options.scrollBottom()
      }
      // 目标命令会修改 session_context；刷新会话元数据，让标题旁的状态胶囊即时同步。
      if (ownsCurrentView() && /^\/goal(?:\s|$)/i.test(text)) {
        await options.fetchSessions()
      }
      // 工作区命令可能修改绑定；同步标题栏的会话工作区。
      if (ownsCurrentView() && /^\/workspace(?:\s|$)/i.test(text)) {
        await options.fetchSessions()
      }
      if (/^(?:\/|／)auto(?:\s|$)/i.test(text)) {
        await options.onAutomaticModeCommand?.()
      }
      // 咕咕若调用了改数据的工具，刷新对应前端视图（项目/日历/文件），免手动刷新页面
      options.refreshAfterTools(usedTools)
      // 生成期间排队的消息：取队首接着发（其自身 finally 会继续取下一条，逐条处理）。
      // 队列本身按 session_id 分组；切到其他会话不清除源会话队列，切回时继续排水。
      if (runAccess && interruptedDelivery && resolvedSid != null && ownsCurrentView()) {
        const id = resolvedSid
        const { runId, message } = interruptedDelivery
        let recovered = false
        try {
          const state = await runAccess.readState(id)
          if (ownsCurrentView() && state.runId === runId && ['preparing', 'running'].includes(state.status)) {
            recovered = true
            await resumeStream(id, runId)
          } else if (ownsCurrentView() && options.syncResumedHistory) {
            await options.syncResumedHistory(id)
            recovered = true
          }
        } catch { /* 保留当前会话，等待下一次状态通知。 */ }
        if (!recovered && ownsCurrentView()) {
          messages.value.push({ id: mkid(), role: 'ai', text: message || i18n.global.t('chatUi.genericError'), time: now() })
          await options.scrollBottom()
        }
      }
      if (ownsCurrentView()) await drainPendingQueue()
    }
  }

  return {
    streaming, abortCtrl, pendingQueue, removeQueued, steerQueued, changeQueued,
    resetSessionTurn, clearPendingQueue, resolvePendingSession,
    restorePendingQueueForSession, restorePendingQueueForDraft, drainPendingQueue,
    waitForPendingQueueWrites, refreshSessionPendingQueue,
    send, stopStreaming, resumeStream, reconcileStaleStreaming,
  }
}
