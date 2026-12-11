import { isImInternalDelegationTool } from '../agent/scenes/im/index.js'
import { isSubagentTool, resolveToolDisplayLabel, subagentToolTarget, toolLabelLocale, toolNames } from '../agent/sessions/tool-labels.js'
import { searcherDefinition } from '../agent/subagent/searcher/definition.js'
import { BUILTIN_AGENT_TOOL_STATE_LABELS } from '../agent/sessions/state-labels.js'
import type { AgentRunner, PortableValue, RunEvent, RunIdentity } from '../agent/models.js'
import { normalizePersistentArtifact } from '../agent/context/history/attachment-refs.js'

const compactionNotices = {
  'zh-CN': {
    started: '上下文较长，正在整理后继续处理。',
    applied: '上下文整理完成。',
    skipped: '本次未能整理上下文，继续处理。',
  },
  'ja-JP': {
    started: 'コンテキストを整理しています。完了後に処理を続けます。',
    applied: 'コンテキストの整理が完了しました。',
    skipped: 'コンテキストを整理できませんでした。処理を続けます。',
  },
  'en-US': {
    started: 'Organizing the context before continuing.',
    applied: 'Context organization complete.',
    skipped: 'Could not organize the context. Continuing.',
  },
}

/** 忽略没有明确结果的完成事件。 */
export function formatImCompactionNotice(
  { phase, applied }: { phase?: unknown; applied?: unknown }, locale?: string | null,
): string | null {
  const text = compactionNotices[toolLabelLocale(locale)]
  if (phase === 'started') return text.started
  if (phase !== 'completed' || typeof applied !== 'boolean') return null
  return applied ? text.applied : text.skipped
}

/** 旧收据的指纹必须与展示文案的标点和语言更新解耦。 */
function legacyToolNoticeText(name: string, status: unknown): string {
  const label = Object.hasOwn(BUILTIN_AGENT_TOOL_STATE_LABELS, name) ? BUILTIN_AGENT_TOOL_STATE_LABELS[name]! : name
  if (status === 'success' || status === 'ok') return `✅ ${label}完成`
  if (status === 'waiting') return `⏸️ ${label}：任务已暂停，等待确认`
  return `⚠️ ${label}未完成`
}

export function resolveImToolLabel(name: string | undefined, display?: unknown, label?: string, locale?: string | null): string {
  const item = display && typeof display === 'object'
    ? display as { shellDescription?: unknown; toolInput?: unknown; toolLabel?: string; toolLabelOverride?: unknown; subagentTarget?: unknown }
    : undefined
  const language = toolLabelLocale(locale)
  const labels: Readonly<Record<string, string>> = toolNames[language]
  if (name && isSubagentTool(name) && item?.subagentTarget === searcherDefinition.name)
    return labels[`${name}_target`]!.replace('{target}', searcherDefinition.name)
  return resolveToolDisplayLabel({ name, input: item?.toolInput, shellDescription: item?.shellDescription,
    override: item?.toolLabelOverride, label: label ?? item?.toolLabel },
    key => Object.hasOwn(labels, key) ? labels[key] : undefined,
    ({ 'zh-CN': '工具', 'ja-JP': 'ツール', 'en-US': 'Tool' })[language])
}

function toolStatusText(label: string, status: unknown, locale?: string | null): string {
  const language = toolLabelLocale(locale)
  if (status === 'success' || status === 'ok')
    return { 'zh-CN': `✅ ${label}：完成`, 'ja-JP': `✅ ${label}：完了`, 'en-US': `✅ ${label}: completed` }[language]
  if (status === 'waiting')
    return { 'zh-CN': `⏸️ ${label}：任务已暂停，等待确认`, 'ja-JP': `⏸️ ${label}：確認待ち`, 'en-US': `⏸️ ${label}: awaiting confirmation` }[language]
  return { 'zh-CN': `⚠️ ${label}：未完成`, 'ja-JP': `⚠️ ${label}：未完了`, 'en-US': `⚠️ ${label}: not completed` }[language]
}

export function formatImToolStatus(label: string, status: unknown,
  sanitize: (label: string) => string = value => value, locale?: string | null): string {
  const safe = [...sanitize(label.replace(/\s+/gu, ' '))].slice(0, 80).join('')
  return toolStatusText(safe, status, locale)
}

export interface ImToolReceipt {
  display?: unknown
  name?: string
  label?: string
  status?: string
  result?: unknown
}

/** 委派工具只向 IM 提供稳定名称、状态和耗时。派单事件保留既有的正文收尾信号。 */
export function projectImDelegationTool(event: RunEvent, includeTarget = true): RunEvent {
  if (event.type === 'tool_call') return { ...event, payload: {} }
  const { toolCallId, name, status, display } = event.payload
  const item = display && typeof display === 'object' && 'kind' in display && display.kind === 'tool'
    && 'eventId' in display && typeof display.eventId === 'string' ? display : undefined
  const duration = item && 'toolDurationMs' in item && typeof item.toolDurationMs === 'number'
    && Number.isFinite(item.toolDurationMs) ? item.toolDurationMs : undefined
  const target = includeTarget && item && typeof name === 'string' && isSubagentTool(name)
    ? subagentToolTarget('toolInput' in item ? item.toolInput : undefined, event.payload.result) : undefined
  return { ...event, payload: { toolCallId, name, status,
    ...(duration === undefined ? {} : { toolDurationMs: duration }),
    ...(item ? { display: { kind: 'tool', eventId: item.eventId, toolCallId, toolName: name, toolStatus: status, toolDurationMs: duration,
      ...(target === searcherDefinition.name ? { subagentTarget: target } : {}),
    } } : {}),
  } }
}

/** 展示已提交的工具状态。只读取明确允许展示的投递状态，不输出工具参数或原始结果。 */
export function formatImToolReceipt(event: ImToolReceipt, sanitize: (label: string) => string = value => value, locale?: string | null): string {
  const succeeded = event.status === 'success' || event.status === 'ok'
  if (event.name === 'send_file') {
    let result = event.result
    if (typeof result === 'string') {
      try { result = JSON.parse(result) } catch { result = null }
    }
    const delivery = result && typeof result === 'object' && 'delivery_status' in result ? result.delivery_status : null
    const language = toolLabelLocale(locale)
    if (delivery === 'sent') return { 'zh-CN': '✅ 平台已接受文件发送', 'ja-JP': '✅ プラットフォームがファイル送信を受理しました', 'en-US': '✅ Platform accepted the file delivery' }[language]
    if (delivery === 'unknown') return { 'zh-CN': '⚠️ 文件发送结果未确认，请先检查是否收到', 'ja-JP': '⚠️ ファイル送信を確認できません。受信を確認してください', 'en-US': '⚠️ File delivery unconfirmed. Check whether it arrived' }[language]
    if (delivery === 'failed') return { 'zh-CN': '⚠️ 文件未能发送，请检查原因后重新发起请求', 'ja-JP': '⚠️ ファイルを送信できませんでした。原因を確認して再試行してください', 'en-US': '⚠️ File delivery failed. Check the cause and try again' }[language]
    if (succeeded) return { 'zh-CN': '📎 文件已准备，将在回复结束后尝试发送', 'ja-JP': '📎 ファイルを準備しました。返信後に送信します', 'en-US': '📎 File prepared for delivery after this reply' }[language]
  }
  return formatImToolStatus(resolveImToolLabel(event.name, event.display, event.label, locale), event.status, sanitize, locale)
}

export type ImDeliveryResult = 'accepted' | 'rejected' | 'unknown'
export type ImDeliveryAcknowledgement = ImDeliveryResult | { readonly outcome: ImDeliveryResult; readonly evidence?: PortableValue }
/** 由真实outbox事件产生，平台回执不得自行声明final。 */
export interface ImDeliveryEventFact { readonly eventType: RunEvent['type']; readonly sequence: number; readonly final: boolean }
export interface ImRunDeliveryPorts<C> {
  readonly runner: Pick<AgentRunner<C>, 'start'>
  /** 必须查询已提交、按sequence排序的持久outbox；独立于Runner发布ACK。 */
  readonly events: { readAfter(identity: RunIdentity, sequence: number): Promise<readonly RunEvent[]> }
  /** Host实现必须按owner/session/run隔离并以CAS或租约串行化整个投递过程。 */
  readonly receipts: {
    cursor(identity: RunIdentity): Promise<number>
    /** 原子登记意图；相同key不同fingerprint必须报错。pending表示结果不明，不得重发。 */
    begin(identity: RunIdentity, key: string, fingerprint: string): Promise<'new' | 'accepted' | 'pending' | 'unknown'>
    settle(identity: RunIdentity, key: string, result: ImDeliveryResult, evidence?: PortableValue, event?: ImDeliveryEventFact): Promise<void>
    /** round_end已发送时，只提升相同正文的终态事实，绝不再次调用平台。 */
    confirmFinal?(identity: RunIdentity, key: string, fingerprint: string, event: ImDeliveryEventFact): Promise<void>
    advance(identity: RunIdentity, expectedSequence: number, nextSequence: number): Promise<void>
  }
  /** 稳定规范JSON的不可逆摘要；对象字段顺序不影响结果，不得返回正文、附件名或凭据。 */
  digest(value: unknown): string
  authorize(identity: RunIdentity): Promise<boolean>
  /** 同一持久投递入口的可选平台流投影；正文由它独占，不能在observeRun旁路发送。 */
  /** 宿主按平台与用户偏好决定是否提前发送普通消息的中间轮正文。 */
  readonly showIntermediateReplies?: boolean
  readonly toolLocale?: string | null
  readonly stream?: { project(input: { identity: RunIdentity; deliveryId: string; event: RunEvent }): Promise<ImDeliveryAcknowledgement> }
  readonly sender: {
    text(input: { identity: RunIdentity; deliveryId: string; text: string; noticeKind?: 'intermediate' }): Promise<ImDeliveryAcknowledgement>
    compactionNotice?(input: { identity: RunIdentity; deliveryId: string; text: string }): Promise<ImDeliveryAcknowledgement>
    toolNotice?(input: { identity: RunIdentity; deliveryId: string; text: string }): Promise<ImDeliveryAcknowledgement>
    artifact(input: { identity: RunIdentity; deliveryId: string; artifact: PortableValue }): Promise<ImDeliveryAcknowledgement>
    /** 可信交互服务按event身份读取prompt；不转发工具参数或秘密。 */
    interaction(input: { identity: RunIdentity; deliveryId: string; event: RunEvent }): Promise<ImDeliveryAcknowledgement>
  }
}

/** 公开错误只保留固定原因，不携带上游异常、聊天或附件信息。 */
export class ImRunDeliveryBlocked extends Error {
  constructor(readonly reason: 'unauthorized' | 'rejected' | 'unknown' | 'stopped') { super('IM 投递尚未完成'); this.name = 'ImRunDeliveryBlocked' }
}
function sameIdentity(left: RunIdentity, right: RunIdentity): boolean {
  return left.ownerId === right.ownerId && left.sessionId === right.sessionId && left.runId === right.runId
}
function validateIdentity(identity: RunIdentity): void {
  if (![identity.ownerId, identity.sessionId, identity.runId].every(value => typeof value === 'string' && value.length > 0))
    throw new TypeError('IM 运行身份无效')
}

/** 已提交Run事件到IM的串行投递。这里没有模型循环，也不实现存储或平台协议。 */
function createDelivery<C>(ports: Omit<ImRunDeliveryPorts<C>, 'runner'>) {
  async function readCursor(identity: RunIdentity): Promise<number> {
    validateIdentity(identity)
    const cursor = await ports.receipts.cursor(identity)
    if (!Number.isSafeInteger(cursor) || cursor < 0) throw new Error('IM 投递游标无效')
    return cursor
  }
  function validateEvent(identity: RunIdentity, event: RunEvent, sequence: number): void {
    if (!sameIdentity(identity, event.identity)) throw new Error('IM 事件运行身份不匹配')
    if (!Number.isSafeInteger(event.sequence) || event.sequence < 1 || !Number.isSafeInteger(event.round) || event.round < 0 || typeof event.id !== 'string' || !event.id)
      throw new Error('IM 运行事件无效')
    if (event.sequence > sequence + 1) throw new Error('IM 运行事件序列缺失')
  }
  async function deliver(identity: RunIdentity, key: string, value: unknown, send: (deliveryId: string) => Promise<ImDeliveryAcknowledgement>, signal?: AbortSignal, event?: ImDeliveryEventFact): Promise<void> {
    if (signal?.aborted) throw new ImRunDeliveryBlocked('stopped')
    if (!await ports.authorize(identity)) throw new ImRunDeliveryBlocked('unauthorized')
    const fingerprint = ports.digest(value)
    const receipt = await ports.receipts.begin(identity, key, fingerprint)
    if (receipt === 'accepted') {
      if (event?.final) await ports.receipts.confirmFinal?.(identity, key, fingerprint, event)
      return
    }
    if (receipt !== 'new') throw new ImRunDeliveryBlocked('unknown')
    // 意图登记后再复核授权，避免异步存储期间撤权仍然发出消息。
    const authorized = await ports.authorize(identity)
    if (signal?.aborted || !authorized) {
      await ports.receipts.settle(identity, key, 'rejected')
      throw new ImRunDeliveryBlocked(signal?.aborted ? 'stopped' : 'unauthorized')
    }
    let acknowledgement: ImDeliveryAcknowledgement
    try { acknowledgement = await send(ports.digest([identity.ownerId, identity.sessionId, identity.runId, key])) }
    catch {
      await ports.receipts.settle(identity, key, 'unknown')
      throw new ImRunDeliveryBlocked('unknown')
    }
    let result = typeof acknowledgement === 'string' ? acknowledgement : acknowledgement?.outcome
    let evidence = typeof acknowledgement === 'object' && acknowledgement !== null && result === 'accepted' ? acknowledgement.evidence : undefined
    try {
      // 仅传递有界可移植JSON；Host另行复核平台事实和完整可信scope。
      let count = 0
      const validate = (value: unknown, depth: number): void => {
        if (++count > 8192 || depth > 12) throw Error()
        if (value === null || typeof value === 'boolean' || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) return
        if (Array.isArray(value)) { for (const item of value) validate(item, depth + 1); return }
        if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) throw Error()
        for (const item of Object.values(value)) validate(item, depth + 1)
      }
      if (evidence !== undefined) { validate(evidence, 0); if (new TextEncoder().encode(JSON.stringify(evidence)).length > 65536) throw Error() }
    } catch { result = 'unknown'; evidence = undefined }
    if (!['accepted', 'rejected', 'unknown'].includes(result)) result = 'unknown'
    await ports.receipts.settle(identity, key, result, evidence, event)
    if (result !== 'accepted') throw new ImRunDeliveryBlocked(result)
  }
  async function project(identity: RunIdentity, event: RunEvent, sequence: number, signal?: AbortSignal): Promise<number> {
    validateEvent(identity, event, sequence)
    if (event.sequence <= sequence) return sequence
    if (signal?.aborted) throw new ImRunDeliveryBlocked('stopped')
    const text = typeof event.payload.text === 'string' ? event.payload.text : ''
    const fact: ImDeliveryEventFact = { eventType: event.type, sequence: event.sequence, final: event.type === 'final' && event.payload.status === 'completed' && text.trim().length > 0 }
    if (event.type === 'final' && !['completed', 'failed', 'unknown', 'cancelled'].includes(String(event.payload.status))) throw new Error('IM 运行终态无效')
    if (event.type === 'interaction_required' && (typeof event.payload.interactionId !== 'string' || !event.payload.interactionId
      || !['question', 'confirmation', 'credential'].includes(String(event.payload.kind)) || typeof event.payload.toolCallId !== 'string' || !event.payload.toolCallId)) throw new Error('IM 交互身份无效')
    if (event.type === 'interaction_resolved' && (typeof event.payload.interactionId !== 'string' || !event.payload.interactionId
      || !['answered', 'confirmed', 'cancelled', 'aborted', 'expired'].includes(String(event.payload.status)))) throw new Error('IM 交互结果身份无效')
    const internalTool = (event.type === 'tool_call' || event.type === 'tool_done')
      && isImInternalDelegationTool(event.payload.name)
    const compactionBarrier = Boolean(ports.sender.compactionNotice && event.type === 'compaction' && event.payload.phase === 'started')
    const toolEvent = internalTool ? projectImDelegationTool(event) : event
    if (ports.stream && (compactionBarrier || ['token', 'text_end', 'tool_call', 'tool_done', 'round_end', 'final', 'interaction_required', 'interaction_resolved', 'run_waiting', 'run_resumed'].includes(event.type))) {
      const streamed = internalTool ? toolEvent
        : event.type === 'interaction_required' ? { ...event, payload: { interactionId: event.payload.interactionId, kind: event.payload.kind, toolCallId: event.payload.toolCallId } }
        : event.type === 'interaction_resolved' ? { ...event, payload: { interactionId: event.payload.interactionId, status: event.payload.status } } : event
      // 展示标题是可变投影，旧投递收据仍使用原有的稳定指纹。
      await deliver(identity, `stream:${event.sequence}`, internalTool ? projectImDelegationTool(event, false) : streamed,
        deliveryId => ports.stream!.project({ identity, deliveryId, event: streamed }), signal, fact)
    }
    if (ports.sender.compactionNotice && event.type === 'compaction') {
      const notice = formatImCompactionNotice(event.payload, ports.toolLocale)
      if (notice) {
        try {
          // 旧版始终按中文文案登记，恢复时沿用原指纹。
          await deliver(identity, `compaction-notice:${event.sequence}`, formatImCompactionNotice(event.payload),
            deliveryId => ports.sender.compactionNotice!({ identity, deliveryId, text: notice }), signal)
        } catch (error) {
          if (!(error instanceof ImRunDeliveryBlocked) || !['unknown', 'rejected'].includes(error.reason)) throw error
        }
      }
    }
    if (ports.sender.toolNotice && event.type === 'tool_done') {
      const { name, status, display, result } = toolEvent.payload
      if (typeof name === 'string' && /^[\w.:-]{1,120}$/u.test(name) && name !== 'choose_no_reply') {
        const notice = formatImToolReceipt({ name, status: typeof status === 'string' ? status : undefined, display, result },
          undefined, ports.toolLocale)
        try {
          // 提示独立记账，投递不明时不得阻塞后续正文或重复外发。
          // 保留已登记的摘要指纹，避免旧回执在恢复游标时产生冲突。
          await deliver(identity, `tool-notice:${event.sequence}`, legacyToolNoticeText(name, status),
            deliveryId => ports.sender.toolNotice!({ identity, deliveryId, text: notice }), signal)
        } catch (error) {
          if (!(error instanceof ImRunDeliveryBlocked) || !['unknown', 'rejected'].includes(error.reason)) throw error
        }
      }
    }
    if (!ports.stream && ports.showIntermediateReplies !== false && event.type === 'round_end' && text) {
      await deliver(identity, `round:${event.round}:text`, text,
        deliveryId => ports.sender.text({ identity, deliveryId, text, noticeKind: 'intermediate' }), signal, fact)
    } else if (event.type === 'interaction_required') {
      if (typeof event.payload.interactionId !== 'string' || !event.payload.interactionId ||
        !['question', 'confirmation', 'credential'].includes(String(event.payload.kind)) ||
        typeof event.payload.toolCallId !== 'string' || !event.payload.toolCallId) throw new Error('IM 交互身份无效')
      // 只把交互标识交给可信sender，拒绝将意外附带的工具正文透传。
      const safeEvent = { ...event, payload: { interactionId: event.payload.interactionId, kind: event.payload.kind, toolCallId: event.payload.toolCallId } }
      await deliver(identity, `interaction:${event.payload.interactionId}`, safeEvent.payload, deliveryId => ports.sender.interaction({ identity, deliveryId, event: safeEvent }), signal, { ...fact, final: false })
    } else if (event.type === 'final' && (!ports.stream || event.payload.errorCode === 'insufficient_credits')) {
      const status = event.payload.status
      if (!['completed', 'failed', 'unknown', 'cancelled'].includes(String(status))) throw new Error('IM 运行终态无效')
      if (text && status !== 'cancelled') {
        // 正常final与round_end共用key；early-exit无round_end也能投递。
        const key = status === 'completed' ? `round:${event.round}:text` : `final:${event.sequence}:text`
        await deliver(identity, key, text, deliveryId => ports.sender.text({ identity, deliveryId, text }), signal, fact)
      }
    }
    if (event.type === 'final' && event.payload.status !== 'cancelled' && event.payload.files !== undefined && !Array.isArray(event.payload.files))
      throw new Error('IM 制品列表无效')
    const artifacts: unknown[] = event.type === 'tool_done' && event.payload.artifact !== undefined ? [event.payload.artifact]
      : event.type === 'final' && event.payload.status !== 'cancelled' && Array.isArray(event.payload.files) ? event.payload.files : []
    for (const value of artifacts) {
      const artifact = normalizePersistentArtifact(value)
      // 链接按钮由工具立即投递，此制品只供会话界面显示。
      if (artifact && typeof artifact === 'object' && !Array.isArray(artifact) && 'kind' in artifact && artifact.kind === 'link_buttons') continue
      const files = artifact && typeof artifact === 'object' && !Array.isArray(artifact)
        && 'kind' in artifact && artifact.kind === 'generated_images' && Array.isArray(artifact.files)
        ? artifact.files as PortableValue[] : [artifact]
      for (const file of files) {
        const key = `artifact:${ports.digest(file)}`
        await deliver(identity, key, file, deliveryId => ports.sender.artifact({ identity, deliveryId, artifact: file }), signal, { ...fact, final: false })
      }
    }
    await ports.receipts.advance(identity, sequence, event.sequence)
    return event.sequence
  }
  /** 由既有持久调度器选定start/resume；投递器只消费该真实运行，不自行决定重启。 */
  async function consume(identity: RunIdentity, events: AsyncIterable<RunEvent>, signal?: AbortSignal): Promise<void> {
      let sequence = await readCursor(identity)
      let deliveryError: unknown
      let blocked = false
      for await (const event of events) {
        if (blocked) continue
        try { sequence = await project(identity, event, sequence, signal) }
        catch (error) { blocked = true; deliveryError = error }
      }
      if (blocked) throw deliveryError
  }
  return {
    consume,
    /** 仅重放已提交出站事件，绝不启动Provider、工具或Runner.resume。 */
    async recover(identity: RunIdentity, signal?: AbortSignal): Promise<void> {
      let sequence = await readCursor(identity)
      // 生产RunStore按页读取outbox；不能把一页成功误报为全部投递已完成。
      while (true) {
        if (signal?.aborted) throw new ImRunDeliveryBlocked('stopped')
        const events = await ports.events.readAfter(identity, sequence)
        if (!events.length) return
        const previous = sequence
        for (const event of events) sequence = await project(identity, event, sequence, signal)
        if (sequence <= previous) throw new Error('IM 投递恢复游标未前进')
      }
    },
  }
}

/** 活Run投递共用恢复规则；投递停止后仍排空真实Runner，业务取消由Runner管理。 */
export function createImRunDelivery<C>(ports: ImRunDeliveryPorts<C>) {
  const delivery = createDelivery(ports)
  return { ...delivery, async start(identity: RunIdentity, options?: Parameters<AgentRunner<C>['start']>[1], signal?: AbortSignal) {
    await delivery.consume(identity, ports.runner.start(identity, options), signal)
  } }
}

/** 独立恢复只接受持久outbox与实际sender，不要求或构造Runner。 */
export function createImRunDeliveryRecovery<C>(ports: Omit<ImRunDeliveryPorts<C>, 'runner'>) {
  const delivery = createDelivery(ports)
  return { recover: delivery.recover }
}
