import { resolveQqNoticeTarget, type QqNoticeKind } from '@gugu/gateway/qq'
import { sendImGroupReplyCharts, type ImLinkButtonWire, type ImProcessNotice } from '@gugu/gateway'
import { createDesktopImChartRenderer } from './projection.js'
import { runDesktopWorkspaceExtra, type DesktopWorkspaceCommands } from '../../../agent/workspace-command.js'
import type { DesktopImMediaRoute } from './attachments.js'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { safeStorage } from 'electron'
import { deliverImPrompt, projectImChoiceButtons, formatImToolReceipt, replyToImMemoryCommand, readImAddressedCommand, createImRequestedReply, parseImReceivedMessage, type ImConnectionIdentity, type ImInboundConsumption, type ImReceivedMessage } from '@gugu/gateway'
import { redactToolError, type RunEvent } from '@gugu/core/agent'
import { immediateImCommandReply, isExplicitImCancel, normalizeImWorkspaceArgument, runImAutomaticModeCommand, runImForgetCommand } from '@gugu/core/im/shortcut'
import { agentCommandMenu, createImModelCommand, desktopWorkspaceReply, parseAgentGoalArgument, parseDesktopWorkspaceCommand } from '@gugu/core/agent/commands/menu'
import { formatImCompactionNotice } from '@gugu/core/im/run-delivery'
import { isAttentionSourceKind } from '@gugu/core/im/attention/directive'
import type { DesktopAgentEventPage, DesktopAppearancePreferences } from '@gugu/core/desktop'
import { DesktopError } from '../../../../core-host.js'
import { isDesktopCredentialDecryptError } from '../../../auth/store.js'
import type { IpcHost } from '../../../../adapters/ipc/types.js'
import { desktopImEventKey, type DesktopImEnvelope } from '../inbound/inbox.js'
import type { createDesktopAgentModelService } from '../../../agent/model.js'

type Prompt = { prompt_id: number; title?: string; body?: string; options: { id: string; label: string; token: string }[] }
interface DesktopImStream {
  project(event: RunEvent): Promise<Outcome>
  close(): Promise<void>
}
type Outcome = 'accepted' | 'rejected' | 'unknown'
type SendResult = Outcome | { outcome: Outcome; platformMessageIds?: readonly string[] }
type AcceptedReplyFact = { platformMessageIds: readonly string[]; recipientSenderId: string; sentAtMs: number; sourceAttentionKind?: string }
type Prepared = { sessionId: number; runId: string | null; eventKey: string; sealedEvent: string; clientId: string; hasPending?: true }

export async function stopDesktopImRun(host: IpcHost, event: ImReceivedMessage, connectionId: string, ownerPlatformUserId?: string) {
  const hash = createHash('sha256').update(JSON.stringify([connectionId, desktopImEventKey(event), 'stop'])).digest('hex')
  const operation = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
  const { outcome } = await host.request<{ outcome: string }>('im.inbox.cancelRun', {
    platform: event.scope.platform, connectionId, chatType: event.scope.chatType, platformUserId: event.scope.platformUserId,
    ...(ownerPlatformUserId === undefined ? {} : { ownerPlatformUserId }),
  }, operation)
  return outcome === 'requested' ? '🛑 已停止当前任务'
    : outcome === 'not_owner' ? '只能停止自己发起的任务。'
      : outcome === 'already_completed' ? '这个任务已经结束啦～' : '当前没有正在运行的任务。'
}

export async function readDesktopImRunStatus(host: IpcHost, event: ImReceivedMessage, connectionId: string, ownerPlatformUserId?: string) {
  const { status } = await host.request<{ status: string }>('im.inbox.status', {
    platform: event.scope.platform, connectionId, chatType: event.scope.chatType, platformUserId: event.scope.platformUserId,
    ...(ownerPlatformUserId === undefined ? {} : { ownerPlatformUserId }),
  })
  if (status === 'compacting') return '正在整理上下文。'
  if (status === 'waiting_agent') return '正在等待子 Agent 的消息。'
  return status === 'waiting' ? '正在等待你的确认。'
    : status === 'preparing' || status === 'running' ? '当前任务仍在运行。' : '当前没有正在运行的任务。'
}

/** 入队前处理停止和状态。空闲时保留自然语言的正常入站行为。 */
export function isDesktopImTextCancel(event: ImReceivedMessage, hasMedia = false) {
  return !hasMedia && !event.quotedText && isExplicitImCancel(readImAddressedCommand(event).semantic)
}

export async function tryDesktopImRunControl(host: IpcHost, event: ImReceivedMessage, connectionId: string,
  options: { hasMedia?: boolean; ownerPlatformUserId?: string; authorize(): Promise<boolean> }) {
  const { command } = readImAddressedCommand(event)
  const owner = options.ownerPlatformUserId
  if (command && !command.argument && (command.name === 'stop' || command.name === 'status')) {
    if (!await options.authorize()) return null
    return (command.name === 'stop' ? stopDesktopImRun : readDesktopImRunStatus)(host, event, connectionId, owner)
  }
  if (!isDesktopImTextCancel(event, options.hasMedia) || !await options.authorize()) return null
  return cancelDesktopImRunFromText(host, event, connectionId, owner)
}

export async function cancelDesktopImRunFromText(host: IpcHost, event: ImReceivedMessage, connectionId: string, ownerPlatformUserId?: string) {
  const { outcome } = await host.request<{ outcome: string }>('im.inbox.cancelRun', {
    platform: event.scope.platform, connectionId, chatType: event.scope.chatType, platformUserId: event.scope.platformUserId,
    ...(ownerPlatformUserId === undefined ? {} : { ownerPlatformUserId }),
  })
  return outcome === 'requested' ? '好的，那这个先不继续啦～'
    : outcome === 'already_completed' ? '这个任务已经结束啦～'
      : outcome === 'not_owner' ? '这个不是你发起的任务哦，咕咕还在忙～' : null
}

export function createDesktopImDispatch(host: IpcHost, encryption: Pick<typeof safeStorage, 'decryptStringAsync'>,
  model: Pick<ReturnType<typeof createDesktopAgentModelService>, 'resolveRunModelSelection'> & Partial<Pick<ReturnType<typeof createDesktopAgentModelService>, 'listForChat' | 'selectForChat'>>,
  readPreferences?: () => Promise<DesktopAppearancePreferences>,
  report?: (code: string, error: unknown, method?: string) => void, registerMedia?: (route: DesktopImMediaRoute) => () => void,
  workspaceCommands?: DesktopWorkspaceCommands) {
  const runModelCommand = createImModelCommand()
  return async (options: {
    connection: ImConnectionIdentity; connectionId: string; signal: AbortSignal
    createStream?(target: { eventKey: string; runId: string; sessionId: number; messageId: string; referenceMessageId?: string; preferences?: DesktopAppearancePreferences }): Promise<DesktopImStream | undefined>
    startTyping?(replyContext: string): () => Promise<void>
    sendOwnerPrivate?(text: string): Promise<Outcome>
    sendPrompt?(prompt: Prompt, recipient: string): Promise<string | null>
    sendGroupPrompt?(prompt: Prompt, event: ImReceivedMessage): Promise<string | null>
    media?: DesktopImMediaRoute['media']
    chartMedia?: DesktopImMediaRoute['media']
    authorize(): Promise<boolean>
    sendActiveNotice?(reply: NonNullable<ReturnType<typeof createImRequestedReply>>): Promise<Outcome>
    send(reply: NonNullable<ReturnType<typeof createImRequestedReply>>, replyContext?: string, senderName?: string): Promise<SendResult>
  } & ({ userId: string; group?: never } | {
    group: { id: string; ownerPlatformUserId: string; authorizeMessage(event: ImReceivedMessage): Promise<boolean>; authorizeFile(event: ImReceivedMessage): Promise<boolean> }; userId?: never
  })) => {
    const { connection, connectionId, signal } = options
    const mediaRoute = options.userId
      ? { connection, connectionId, signal, userId: options.userId }
      : options.group ? { connection, connectionId, signal, group: options.group } : undefined
    const linkMedia = options.chartMedia ?? options.media
    const unregister = linkMedia && mediaRoute && registerMedia?.({
      ...mediaRoute, media: options.media, linkMedia: linkMedia as ImLinkButtonWire, authorize: options.authorize,
    })
    const scope = { platform: connection.platform, connectionId }
    let projection: { runId: string; sessionId: number; cursor: number; messages: Map<string, string>; sentRound?: { text: string; outcome: Outcome }; finalText?: string; prompt?: Prompt; stream?: DesktopImStream; streamOutcome?: Outcome; streamFinal?: boolean; finalReceipt?: { outcome: Outcome; replyFact?: AcceptedReplyFact } } | undefined
    let change = 0
    let pendingWake: AbortController | undefined
    const INBOUND_DEBOUNCE_MS = 100
    let debounceTimer: ReturnType<typeof setTimeout> | undefined
    function wakeDispatch() {
      change++
      pendingWake?.abort()
    }
    function scheduleWakeDispatch() {
      // 定时器锚定在首条通知上，避免高频通知持续重置导致调度无限延后。
      if (debounceTimer) return
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined
        wakeDispatch()
      }, INBOUND_DEBOUNCE_MS)
    }
    const unsubscribeInbox = host.onImInboxChanged?.((platform, id) => {
      if (platform === scope.platform && id === connectionId) scheduleWakeDispatch()
    })
    const unsubscribe = host.onAgentRunChanged?.((sessionId, runId) => {
      if (projection?.sessionId === sessionId && (runId === undefined || projection.runId === runId)) wakeDispatch()
    })
    let lastFailure: string | undefined
    let retryDelay = 1_000
    let consecutivePrepareBusy = 0
    let rpcMethod: string | undefined
    const callRpc: IpcHost['request'] = async (method, params) => {
      try {
        return await host.request(method, params)
      } catch (error) {
        rpcMethod = method
        throw error
      }
    }
    const inbox: ImInboundConsumption<[], Prepared | null,
      [{ eventKey: string } | { eventKey: string; runId: string; action: Outcome; replyFact?: AcceptedReplyFact }], boolean> = {
      claimInbound: () => callRpc('im.inbox.prepare', options.group
        ? { ...scope, chatType: 'group', ownerPlatformUserId: options.group.ownerPlatformUserId } : scope),
      settleInbound: result => 'runId' in result
        ? callRpc('im.inbox.delivery', { ...scope, ...result })
        : callRpc('im.inbox.reject', { ...scope, ...result }),
    }
    let typing: { runId: string; stop: () => Promise<void> } | undefined
    async function stopTyping() {
      const previous = typing
      typing = undefined
      await previous?.stop()
    }
    try {
      while (!signal.aborted) {
        const observed = change
        let keepTyping = false
        let retryRequired = false
        let inboxIdle = false
        try {
          rpcMethod = undefined
          if (!await options.authorize()) return
          const item = await inbox.claimInbound()
          inboxIdle = !item
          if (item) {
            let result: string
            try {
              result = (await encryption.decryptStringAsync(Buffer.from(item.sealedEvent, 'base64'))).result
            } catch (error) {
              // 旧格式或已损坏的未启动收件无法解密，重试不会成功；仅在确认解密失败且尚未建 run 时结案避免队头阻塞。
              if (!item.runId && isDesktopCredentialDecryptError(error) && !signal.aborted) {
                report?.('dispatch_unavailable', error, 'im.inbox.decrypt')
                if (!await options.authorize()) return
                if (await inbox.settleInbound({ eventKey: item.eventKey })) continue
              }
              throw error
            }
            let envelope: DesktopImEnvelope | undefined
            try {
              const candidate = JSON.parse(result) as { event: unknown; replyContext?: unknown; attachments?: unknown; sourceAttentionKind?: unknown; pendingAskResume?: unknown }
              const event = parseImReceivedMessage(connection, candidate.event)
              const replyContext = candidate.replyContext
              const attachments = candidate.attachments
              if (desktopImEventKey(event) === item.eventKey
                && (attachments === undefined || Array.isArray(attachments) && attachments.length <= 32
                  && attachments.every(id => typeof id === 'string' && /^[a-f0-9]{32}$/u.test(id)))
                && (replyContext === undefined || (connection.platform === 'wechat' || connection.platform === 'feishu') && typeof replyContext === 'string')
                && (candidate.sourceAttentionKind === undefined || isAttentionSourceKind(candidate.sourceAttentionKind))
                && (candidate.pendingAskResume === undefined || candidate.pendingAskResume === true && options.group !== undefined))
                envelope = { event, replyContext, attachments,
                  ...(typeof candidate.sourceAttentionKind === 'string' ? { sourceAttentionKind: candidate.sourceAttentionKind } : {}),
                  ...(candidate.pendingAskResume === true ? { pendingAskResume: true } : {}) }
            } catch { /* 解密成功后的无效数据可以结案。 */ }
            const event = envelope?.event
            const matches = event && (options.group
              ? event.scope.chatType === 'group' && event.scope.chatId === options.group.id
              : event.scope.chatType === 'c2c' && event.scope.platformUserId === options.userId)
            if (!event || !matches || (!event.text.trim() && !event.quotedText && !envelope?.attachments?.length)) {
              if (!await options.authorize()) return
              if (!item.runId && await inbox.settleInbound({ eventKey: item.eventKey })) continue
              throw new Error('本机 IM 收件与连接不匹配')
            }
            const replyContext = envelope?.replyContext
            if (!await options.authorize()) return
            if (!item.runId && options.group && !await options.group.authorizeMessage(event)) {
              if (await inbox.settleInbound({ eventKey: item.eventKey })) continue
              return
            }
            if (!item.runId) {
              const { semantic, command, unaddressed } = readImAddressedCommand(event)
              const available = agentCommandMenu().map(item => item.command.slice(1))
              let commandReply = command ? immediateImCommandReply(semantic, available) : null
              if (unaddressed?.name === 'goal') {
                if (!await inbox.settleInbound({ eventKey: item.eventKey })) return
                continue
              }
              const goal = command?.name === 'goal' ? parseAgentGoalArgument(command.argument) : null
              const owner = !options.group || event.scope.platformUserId === options.group.ownerPlatformUserId
              const startGoal = goal === 'create' && owner && !commandReply
              if (command && !startGoal) {
                if (!await inbox.settleInbound({ eventKey: item.eventKey })) return
                if (!commandReply && command.name === 'model') {
                  if (options.group || !owner) commandReply = '请由绑定用户在私聊中切换模型。'
                  else if (model.listForChat && await options.authorize()) {
                    const { listForChat } = model
                    commandReply = await runModelCommand(JSON.stringify([event.scope.platform, options.connectionId, event.scope.chatId, event.scope.platformUserId]),
                      command.argument, { list: async () => {
                        const catalog = await listForChat()
                        const selected = await callRpc<string | null>('agent.sessions.model', { id: item.sessionId })
                        return { ...catalog, defaultId: selected ?? catalog.defaultId }
                      }, select: async id => {
                        if (!await options.authorize()) throw new Error('模型切换授权已失效')
                        await model.resolveRunModelSelection(id)
                        await callRpc('agent.sessions.model', { id: item.sessionId, modelId: id })
                      } }).catch(() => '模型操作失败，请重新发送 /model。')
                  } else commandReply = '当前入口无法切换模型。'
                }
                if (!commandReply && command.name === 'workspace') {
                  const argument = normalizeImWorkspaceArgument(command.argument)
                  const workspace = parseDesktopWorkspaceCommand(argument)
                  if (options.group) commandReply = '请在私聊中查看或绑定工作区。'
                  else commandReply = await runDesktopWorkspaceExtra(argument, workspaceCommands, options.authorize,
                    async () => desktopWorkspaceReply('show', await callRpc('agent.sessions.workspace', {
                      id: item.sessionId, action: 'show', imPlatform: connection.platform, imConnectionId: connectionId,
                    })))
                  if (!commandReply) {
                    if (!workspace) commandReply = '请使用 /workspace list、show、bind <序号或名称> 或 unlink。'
                    else try {
                      const write = workspace.action === 'bind' || workspace.action === 'unlink'
                      const result = await callRpc(write ? 'agent.sessions.setWorkspace' : 'agent.sessions.workspace', {
                        id: item.sessionId, action: workspace.action, imPlatform: connection.platform, imConnectionId: connectionId,
                        ...(workspace.directoryId ? { directoryId: workspace.directoryId } : {}),
                      })
                      commandReply = desktopWorkspaceReply(workspace.action, result)
                    } catch (error) { commandReply = error instanceof DesktopError ? error.message : '工作区命令暂时无法执行。' }
                  }
                }
                if (!commandReply && command.name === 'goal') {
                  if (!owner) commandReply = '只有绑定 Bot 的用户可以管理目标任务。'
                  else if (!goal || goal === 'create') commandReply = '用法：/goal <目标>、/goal status、/goal pause、/goal resume、/goal cancel。'
                  else commandReply = (await callRpc<{ text: string }>('agent.sessions.goal', {
                    id: item.sessionId, action: goal, imPlatform: connection.platform, imConnectionId: connectionId,
                    ...(options.group ? { imGroupSenderId: event.scope.platformUserId } : {}),
                  })).text
                }
                if (!commandReply && command.name === 'new') {
                  if (options.group && event.scope.platformUserId !== options.group.ownerPlatformUserId)
                    commandReply = '只有绑定 Bot 的用户可以开启新对话。'
                  else {
                    const result = await callRpc<{ reset: boolean }>('agent.sessions.resetImContext', {
                      id: item.sessionId, imPlatform: connection.platform, imConnectionId: connectionId,
                      ...(options.group ? { imGroupSenderId: event.scope.platformUserId } : {}),
                    })
                    commandReply = result.reset ? '已开启新对话，旧的对话上下文已清空。' : '请先等待当前任务结束或停止任务。'
                  }
                }
                if (!commandReply && command.name === 'auto') {
                  commandReply = await runImAutomaticModeCommand(command.argument, {
                    owner: !options.group || event.scope.platformUserId === options.group.ownerPlatformUserId,
                    enabled: true,
                    async read() {
                      return (await callRpc<DesktopAppearancePreferences>('preferences.desktop.get')).automaticModeEnabled === true
                    },
                    async write(enabled) {
                      const saved = await host.request<DesktopAppearancePreferences>('preferences.desktop.update',
                        { patch: { automaticModeEnabled: enabled } })
                      return saved.automaticModeEnabled === true
                    },
                  })
                }
                if (!commandReply && command.name === 'forget') {
                  commandReply = await runImForgetCommand(command.argument,
                    !options.group || event.scope.platformUserId === options.group.ownerPlatformUserId, async query => {
                      const preview = await callRpc<{ count: number; revision: string }>('agent.memory.forget', { query })
                      if (!preview.count) return 0
                      if (!await options.authorize()) return 0
                      return (await callRpc<{ count: number }>('agent.memory.forget', { query, revision: preview.revision })).count
                    })
                }
                if (!commandReply && command.name === 'memory') {
                  const sendOwnerPrivate = options.sendOwnerPrivate
                  commandReply = await replyToImMemoryCommand({
                    chatType: event.scope.chatType, signal,
                    async authorizeOwner() {
                      return owner && await options.authorize()
                        && (!options.group || await options.group.authorizeMessage(event!))
                    },
                    readMemory: async () => (await callRpc<{ text: string }>('agent.memory.read')).text,
                    sendOwnerPrivate: sendOwnerPrivate
                      ? async text => await sendOwnerPrivate(text) === 'accepted'
                      : undefined,
                  })
                }
                if (!commandReply && command.name === 'compact') {
                  if (options.group && event.scope.platformUserId !== options.group.ownerPlatformUserId)
                    commandReply = '只有绑定 Bot 的用户可以整理会话上下文。'
                  else try {
                    const { config, id: modelId } = await model.resolveRunModelSelection(await callRpc<string | null>('agent.sessions.model', { id: item.sessionId }) ?? undefined)
                    const { operation } = await callRpc<{ operation: string }>('agent.sessions.compact', {
                      id: item.sessionId, text: semantic, model: config, modelId, clientId: item.clientId,
                      imPlatform: connection.platform, imConnectionId: connectionId,
                      ...(options.group ? { imGroupSenderId: event.scope.platformUserId } : {}),
                    })
                    for (;;) {
                      signal.throwIfAborted()
                      const page = await callRpc<DesktopAgentEventPage>('agent.sessions.events', { id: item.sessionId, runId: operation })
                      if (page.status !== 'running') {
                        const reply = page.events.find(event => event.type === 'content' || event.type === 'error')
                        commandReply = typeof reply?.text === 'string' ? reply.text : '这次整理没有完成，请稍后重试。'
                        break
                      }
                      await delay(250, undefined, { signal })
                    }
                  } catch {
                    signal.throwIfAborted()
                    commandReply = '这次整理没有完成，请稍后重试。'
                  }
                }
                if (!commandReply && command.name === 'status') {
                  try {
                    commandReply = await readDesktopImRunStatus(host, event, connectionId, options.group?.ownerPlatformUserId)
                  } catch { commandReply = '当前无法读取任务状态，请稍后重试。' }
                }
                if (!commandReply && command.name === 'stop')
                  commandReply = await stopDesktopImRun(host, event, connectionId, options.group?.ownerPlatformUserId)
                if (!commandReply) continue
                const reply = createImRequestedReply(event.scope, { ownerId: connection.ownerId,
                  deliveryId: item.clientId, text: commandReply }, connection.platform === 'qq' ? event.eventId : event.platformMessageId)
                if (reply && await options.authorize()) {
                  try { await options.send(reply, replyContext) }
                  catch (error) { report?.('im_command_reply_failed', error) }
                }
                continue
              }
              const selection = await model.resolveRunModelSelection(await callRpc<string | null>('agent.sessions.model', { id: item.sessionId }) ?? undefined)
              if (!await options.authorize()) return
              if (options.group && !await options.group.authorizeMessage(event)) continue
              try {
                await callRpc('agent.sessions.startRun', {
                  id: item.sessionId, text: startGoal ? semantic : event.text, ...(event.quotedText ? { quotedText: event.quotedText } : {}), clientId: item.clientId, model: selection.config, modelId: selection.id, interactive: !options.group && Boolean(options.sendPrompt),
                  ...(options.group ? { groupSender: { id: event.scope.platformUserId, name: event.platformUserName,
                    botId: event.platformBotUserId, otherBotNames: event.otherBotNames,
                    platformSentMs: event.platformSentMs, eventReceivedMs: event.eventReceivedMs } } : {}),
                  ...(envelope?.pendingAskResume ? { resumePassiveMessage: true } : {}),
                  ...(envelope?.attachments ? { attachments: envelope.attachments } : {}),
                })
              } catch (error) {
                // 启动参数/准入被明确拒绝时重试不会成功，必须结案以避免队头阻塞整个收件队列。
                if (error instanceof DesktopError && error.code === 'invalid_request' && !signal.aborted) {
                  report?.('dispatch_unavailable', error, 'agent.sessions.startRun')
                  if (!await options.authorize()) return
                  if (await inbox.settleInbound({ eventKey: item.eventKey })) {
                    if (!options.group) {
                      const reply = createImRequestedReply(event.scope, {
                        ownerId: connection.ownerId,
                        deliveryId: item.clientId,
                        text: error.message || '这条消息暂时无法处理，请补充文字说明后重试。',
                      }, connection.platform === 'qq' ? event.eventId : event.platformMessageId)
                      if (reply && await options.authorize()) {
                        try { await options.send(reply, replyContext) }
                        catch (sendError) { report?.('im_reply_send_failed', sendError) }
                      }
                    }
                    continue
                  }
                }
                throw error
              }
              continue
            }
            const clientId = item.clientId
            const target = { ...scope, eventKey: item.eventKey, runId: item.runId }
            const update = (action: 'begin' | Outcome, noticeKey?: string, replyFact?: AcceptedReplyFact) =>
              action === 'begin' || noticeKey
                ? callRpc<boolean>('im.inbox.delivery', { ...target, action, ...(noticeKey ? { noticeKey } : {}) })
                : inbox.settleInbound({ eventKey: target.eventKey, runId: target.runId, action, ...(replyFact ? { replyFact } : {}) })
            const preferences = options.group ? undefined : await readPreferences?.()
            const makeReply = (text: string, deliveryId: string, originalMessageId?: string, processNotice?: ImProcessNotice) =>
              createImRequestedReply(event.scope, { ownerId: connection.ownerId, deliveryId, text },
                originalMessageId ?? (connection.platform === 'qq' ? event.eventId : event.platformMessageId), processNotice)
            async function sendReply(reply: NonNullable<ReturnType<typeof makeReply>>, trackAcceptedFact = false, active = false): Promise<{ outcome: Outcome; replyFact?: AcceptedReplyFact }> {
              if (!await options.authorize() || options.group && !await options.group.authorizeMessage(event!)) return { outcome: 'rejected' }
              try {
                const sent = active && connection.platform === 'qq'
                  ? await options.sendActiveNotice?.(reply) ?? 'rejected'
                  : connection.platform === 'qq' && options.group && event!.platformUserName
                  ? await options.send(reply, replyContext, event!.platformUserName)
                  : await options.send(reply, replyContext)
                const outcome = typeof sent === 'string' ? sent : sent.outcome
                const ids = typeof sent === 'string' ? [] : [...new Set(sent.platformMessageIds ?? [])]
                const recipientSenderId = options.group ? event!.scope.platformUserId : null
                return { outcome, ...(trackAcceptedFact && outcome === 'accepted' && ids.length && recipientSenderId
                  ? { replyFact: { platformMessageIds: ids, recipientSenderId, sentAtMs: Date.now(),
                    ...(envelope?.sourceAttentionKind ? { sourceAttentionKind: envelope.sourceAttentionKind } : {}) } } : {}) }
              } catch (error) {
                // 回复发送失败必须留痕：否则「模型答了但用户没收到」在日志里完全看不出来。
                report?.('im_reply_send_failed', error)
                return { outcome: 'unknown' }
              }
            }
            async function sendNotice(key: string, text: string, kind: QqNoticeKind = 'reply', standalone = false) {
              const noticeKey = createHash('sha256').update(JSON.stringify([clientId, key])).digest('hex')
              const qq = connection.platform === 'qq' && !standalone ? resolveQqNoticeTarget(kind, event!.eventId, event!.eventReceivedMs) : undefined
              if (qq?.mode === 'rejected') return 'rejected'
              const reply = standalone || qq?.mode === 'active' || connection.platform === 'telegram' && kind !== 'reply'
                ? createImRequestedReply(event!.scope, { ownerId: connection.ownerId, deliveryId: noticeKey, text })
                : makeReply(text, noticeKey, qq?.messageId, qq?.mode === 'passive' && 'processNotice' in qq ? qq.processNotice : undefined)
              if (!reply || !await options.authorize()) return
              if (!await update('begin', noticeKey)) return
              const { outcome } = await sendReply(reply, false, standalone || qq?.mode === 'active')
              await update(outcome, noticeKey)
              return outcome
            }
            if (projection?.runId !== item.runId || projection.sessionId !== item.sessionId) {
              await projection?.stream?.close()
              const stream = options.group ? undefined : await options.createStream?.({ eventKey: item.eventKey, runId: item.runId, sessionId: item.sessionId,
                messageId: event.eventId, referenceMessageId: event.platformMessageId, preferences })
              projection = { runId: item.runId, sessionId: item.sessionId, cursor: 0, messages: new Map(), stream }
            }
            const current = projection
            let status: string
            do {
              const page = await callRpc<DesktopAgentEventPage>('agent.sessions.events', { id: item.sessionId, runId: item.runId, after: current.cursor, imDelivery: true, ...(current.stream ? { imStream: true } : {}),
                ...(current.stream && !options.group && connection.platform === 'feishu' && preferences?.imToolDisplayMode && preferences.imToolDisplayMode !== 'off'
                  ? { imFeishuToolDetails: true } : {}) })
              for (const entry of page.events) {
                if (entry.type === 'im_stream' && current.stream && current.streamOutcome !== 'unknown' && current.streamOutcome !== 'rejected') {
                  const runEvent = entry.runEvent as RunEvent
                  current.streamOutcome = await current.stream.project(runEvent)
                  if (runEvent.type === 'final') current.streamFinal = true
                }
                if (entry.type === 'im_compaction' && typeof entry.sequence === 'number'
                  && !options.group && !(connection.platform === 'telegram' && current.stream)
                  && (connection.platform === 'feishu' || preferences?.imToolDisplayMode !== 'off')) {
                  const notice = formatImCompactionNotice({ phase: entry.phase, applied: entry.applied }, preferences?.locale)
                  if (notice) {
                    if (connection.platform === 'qq' && current.stream && entry.phase === 'started'
                      && current.streamOutcome !== 'unknown' && current.streamOutcome !== 'rejected') {
                      current.streamOutcome = await current.stream.project(entry.runEvent as RunEvent)
                    }
                    if (current.streamOutcome !== 'unknown' && current.streamOutcome !== 'rejected')
                      await sendNotice(`compaction:${entry.sequence}`, notice, 'compaction')
                  }
                }
                if (entry.type === 'round_start') current.sentRound = undefined
                if (entry.type === 'im_round_end' && typeof entry.sequence === 'number' && typeof entry.text === 'string' && entry.text.trim()
                  && !current.stream && preferences?.showIntermediateReplies) {
                  const outcome = await sendNotice(`round:${entry.sequence}`, entry.text, 'intermediate')
                  current.sentRound = { text: entry.text, outcome: outcome ?? 'unknown' }
                }
                if (entry.type === 'im_credit_error' && typeof entry.text === 'string')
                  // 长运行结束时 QQ 的原消息可能已过被动回复时限。
                  await sendNotice('insufficient-credits', entry.text, 'reply', Boolean(options.sendActiveNotice && connection.platform === 'qq'))
                if (entry.type === 'im_final_text' && typeof entry.text === 'string') current.finalText = entry.text
                if (entry.type === 'interaction_required' && entry.resolved !== true
                  && typeof entry.prompt_id === 'number' && Array.isArray(entry.secret_fields)) {
                  if (!entry.secret_fields.length && Array.isArray(entry.options)) {
                    const prompt = projectImChoiceButtons(entry as unknown as Prompt, true)
                    if (prompt) current.prompt = prompt
                  }
                }
                if (entry.type !== 'display_event' || !entry.item || typeof entry.item !== 'object') continue
                const message = entry.item as { kind?: string; eventId?: string; text?: string
                  toolName?: string; toolLabelOverride?: string; toolStatus?: string; toolDurationMs?: number }
                if (message.kind === 'assistant' && typeof message.eventId === 'string' && typeof message.text === 'string')
                  current.messages.set(message.eventId, message.text)
                const toolMode = preferences?.imToolDisplayMode
                if (!(current.stream && (connection.platform === 'feishu' || connection.platform === 'telegram'))
                  && toolMode && toolMode !== 'off' && message.kind === 'tool' && typeof message.eventId === 'string'
                  && typeof message.toolName === 'string' && /^[\w.:-]{1,120}$/u.test(message.toolName)
                  && (message.toolStatus === 'success' || message.toolStatus === 'error')
                  && (toolMode === 'all' || (message.toolDurationMs ?? 0) >= 5000))
                  await sendNotice(`tool:${message.eventId}`, formatImToolReceipt({
                    name: message.toolName, status: message.toolStatus, display: message,
                  }, redactToolError, preferences?.locale), 'tool')
              }
              current.cursor = page.cursor
              status = page.status
              if (!page.hasMore) break
            } while (!signal.aborted)
            if (!await options.authorize()) return
            keepTyping = status === 'preparing' || status === 'running'
            if (!keepTyping || typing?.runId !== item.runId) await stopTyping()
            if (keepTyping && !typing && replyContext && options.startTyping)
              typing = { runId: item.runId, stop: options.startTyping(replyContext) }
            let secretButtonToken: string | undefined
            if ((status === 'waiting' || status === 'running') && !options.group && !current.prompt) {
              const pending = await callRpc<{ pending: boolean; runId?: string; promptId?: number; field?: string | null; awaiting?: number }>(
                'im.inbox.prompt', { ...scope, action: 'has-private-secret' },
              )
              if (pending?.pending && pending.runId === item.runId && typeof pending.promptId === 'number' && !pending.awaiting) {
                const id = pending.promptId
                const singleField = Boolean(pending.field)
                if (singleField && options.sendPrompt && options.userId) {
                  secretButtonToken = randomBytes(24).toString('base64url')
                  current.prompt = { prompt_id: id, title: '补全 MCP 凭据', body: '点击「输入凭据」，然后发送一条纯文本凭据。',
                    options: [{ id: 'input_credentials', label: '输入凭据', token: secretButtonToken }] }
                } else await sendNotice(`secret-start:${id}`, singleField
                  ? '任务正在等待 MCP 凭据。请先在此私聊发送「输入凭据」，然后单独发送一条纯文本凭据。'
                  : '任务正在等待 MCP 凭据。请在咕咕桌面端打开此会话，在凭据表单中安全保存后继续。', 'reply', true)
              }
            }
            const prompt = current.prompt
            const sendPrompt = prompt && (options.group
              ? options.sendGroupPrompt && (() => options.sendGroupPrompt!(prompt, event))
              : options.sendPrompt && options.userId && (() => options.sendPrompt!(prompt, options.userId!)))
            if ((status === 'waiting' || secretButtonToken !== undefined) && prompt && sendPrompt) {
              const request = { ...target, promptId: prompt.prompt_id }
              await deliverImPrompt<string | null>({
                reserve: () => callRpc<boolean>('im.inbox.prompt', {
                  ...request, action: 'begin', ...(secretButtonToken ? { token: secretButtonToken } : {}),
                }),
                authorize: async () => await options.authorize()
                  && (!options.group || await options.group.authorizeMessage(event)),
                send: sendPrompt,
                async settle(messageId) {
                  await callRpc('im.inbox.prompt', { ...request, action: 'settle', messageId })
                  if (!messageId && secretButtonToken)
                    await sendNotice(`secret-text:${prompt.prompt_id}`, '请先在此私聊发送「输入凭据」，然后单独发送一条纯文本凭据。', 'reply', true)
                },
                rejected: null,
              })
              current.prompt = undefined
            }
            if (status === 'waiting' && options.group && item.hasPending) {
              await sendNotice('waiting-queued', '已收到新消息，上一轮正在等待回答或确认。完成上一轮后会继续处理队列。', 'intermediate')
            }
            if (['completed', 'failed', 'startup_failed', 'cancelled', 'unknown'].includes(status)) {
              const messages = [...current.messages.values()].filter(message => message.trim())
              const text = preferences || options.group ? current.finalText ?? messages.at(-1) ?? '' : messages.join('\n\n')
              if (!await options.authorize()) return
              const settleFinal = async (outcome: Outcome, replyFact?: AcceptedReplyFact) => {
                // 投递后 Core 繁忙时保留回执，下一轮只补写状态。
                current.finalReceipt = { outcome, replyFact }
                await update(outcome, undefined, replyFact)
              }
              if (current.stream) await current.stream.close()
              if (current.finalReceipt) await settleFinal(current.finalReceipt.outcome, current.finalReceipt.replyFact)
              else if (!await update('begin')) await update('unknown')
              else {
                if (current.stream) await settleFinal(current.streamOutcome === 'accepted' && !current.streamFinal ? 'unknown' : current.streamOutcome ?? 'unknown')
                else if (status === 'completed' && current.sentRound?.text === text && current.sentRound.outcome !== 'rejected')
                  await settleFinal(current.sentRound.outcome)
                else {
                  const reply = makeReply(text, item.clientId)
                  if (reply && status === 'completed') {
                    const group = options.group
                    const chartMedia = options.chartMedia ?? options.media
                    if (group && chartMedia) {
                      const authorize = async () => !signal.aborted && await options.authorize()
                        && await group.authorizeMessage(event)
                      const sent = await sendImGroupReplyCharts({ platform: chartMedia, scope: event.scope, text: reply.text,
                        signal, authorize, renderCharts: createDesktopImChartRenderer(host, authorize),
                        async sendText(text) {
                          const part = await sendReply({ ...reply, text }, true)
                          return { outcome: part.outcome, platformMessageIds: part.replyFact?.platformMessageIds }
                        },
                      })
                      const ids = sent.platformMessageIds
                      await settleFinal(sent.outcome, sent.outcome === 'accepted' && ids?.length ? {
                        platformMessageIds: [...ids], recipientSenderId: event.scope.platformUserId, sentAtMs: Date.now(),
                        ...(envelope?.sourceAttentionKind ? { sourceAttentionKind: envelope.sourceAttentionKind } : {}),
                      } : undefined)
                    } else {
                      const sent = await sendReply(reply, Boolean(group))
                      await settleFinal(sent.outcome, sent.replyFact)
                    }
                  } else await settleFinal('rejected')
                }
              }
              projection = undefined
              continue
            }
          }
        } catch (error) {
          retryRequired = true
          if (!signal.aborted) {
            const errorCode = error instanceof DesktopError ? error.code : 'internal_error'
            const prepareBusy = rpcMethod === 'im.inbox.prepare' && errorCode === 'busy'
            consecutivePrepareBusy = prepareBusy ? consecutivePrepareBusy + 1 : 0
            const signature = JSON.stringify([rpcMethod, errorCode])
            // 保留持续争用告警，短暂背压按正常补读流程恢复。
            if ((!prepareBusy || consecutivePrepareBusy >= 3) && signature !== lastFailure) {
              report?.(errorCode === 'model_unavailable' ? 'im_model_unavailable' : 'dispatch_unavailable', error, rpcMethod)
              lastFailure = signature
            }
          }
          // 收件已持久化，下次迭代从原状态恢复。
        } finally {
          if (!retryRequired) {
            lastFailure = undefined
            consecutivePrepareBusy = 0
            retryDelay = 1_000
          }
          if (!keepTyping || signal.aborted) await stopTyping()
        }
        if (!retryRequired && change !== observed) continue
        const wake = new AbortController()
        if (!retryRequired) pendingWake = wake
        try {
          const waitSignal = AbortSignal.any([signal, wake.signal])
          if (!retryRequired && unsubscribeInbox && unsubscribe) {
            if (!waitSignal.aborted) await new Promise<void>(resolve => {
              waitSignal.addEventListener('abort', () => resolve(), { once: true })
            })
          } else {
            await delay(inboxIdle ? 3_000 : retryDelay, undefined, { signal: waitSignal }).catch(() => {})
          }
          if (retryRequired) retryDelay = Math.min(30_000, retryDelay * 2)
        } finally {
          pendingWake = undefined
        }
      }
    } finally {
      if (debounceTimer) clearTimeout(debounceTimer)
      if (unregister) unregister()
      unsubscribe?.()
      unsubscribeInbox?.()
      await projection?.stream?.close()
      await stopTyping()
    }
  }
}
