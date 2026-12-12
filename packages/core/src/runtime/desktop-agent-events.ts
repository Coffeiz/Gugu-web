import { isImInternalDelegationTool } from '../agent/scenes/im/index.js'
import type { Kysely } from 'kysely'
import type { Database } from '../data/schema.js'
import { CoreError } from '../contracts/index.js'
import { MAX_AGENT_RESPONSE, type DesktopAgentEventPage } from '../contracts/desktop.js'
import { reconstructionStatusEvent, startupFailureEvent } from '../agent/run/event-stream.js'
import { projectPersistentToolInput } from '../agent/runner/tool-projection.js'
import { projectAgentRunEvent } from '../agent/run/event-projection.js'
import { projectImDelegationTool } from '../im/run-delivery.js'
import { createSqliteAgentAdmission } from '../agent/run/sqlite-admission.js'
import { createSqliteAgentRunCoordination } from '../agent/run/sqlite-coordination.js'
import { loadSqliteAgentRunSecret } from '../agent/run/sqlite-secret.js'
import { createSqliteAgentRunStore } from '../agent/run/sqlite-store.js'
import { settleClosedSqliteInteraction } from '../agent/run/sqlite-recovery.js'
import { createSqliteInteractionProjection } from '../agent/interactions/sqlite-projection.js'

/** 宿主可按运行和游标补读已提交的展示事件。 */
export function createDesktopAgentEventReader(db: Kysely<Database>, databasePath: string, ownerId: string) {
  const admission = createSqliteAgentAdmission(db)
  let reader: Awaited<ReturnType<typeof openReader>> | undefined
  async function openReader() {
    const secret = await loadSqliteAgentRunSecret(db, databasePath)
    const store = createSqliteAgentRunStore(db, secret, {
      async writeHistory() { throw new Error('事件读取端口不能写入历史') },
    })
    const { readState } = createSqliteAgentRunCoordination(db, store,
      async identity => {
        const checkpoint = await store.read(identity)
        // 界面继续观察原 Run，内部执行器仍按持久等待状态释放执行槽。
        if (checkpoint?.status === 'waiting' && (checkpoint.subagentWaitChildId || checkpoint.agentInboxWaiting))
          return { sequence: checkpoint.sequence, status: 'waiting_agent' }
        return checkpoint
      })
    return { store, readState,
      projection: createSqliteInteractionProjection(db, secret) }
  }
  return async (sessionId: number, runId: string | undefined, after: number, stateOnly = false, imDelivery = false, imStream = false, reportAgentWait = false, imFeishuToolDetails = false): Promise<DesktopAgentEventPage> => {
    if (runId === undefined && after !== 0) throw new CoreError('invalid_request', '续读事件必须指定运行')
    const active = await admission.active(ownerId, sessionId, runId)
    if (!active || (runId !== undefined && !active.identity)) throw new CoreError('not_found', '会话或运行不存在')
    const identity = active.identity
    if (!identity) return { runId: null, events: [], cursor: 0, status: 'idle', hasMore: false,
      ...(stateOnly ? { executionState: active.executionState } : {}) }
    await settleClosedSqliteInteraction(db, databasePath, identity)
    const { store, readState, projection } = reader ??= await openReader()
    if (stateOnly) {
      const state = await readState(identity)
      if (reportAgentWait && state?.status === 'waiting_agent')
        return { runId: identity.runId, status: 'waiting_agent', events: [], cursor: state.sequence, hasMore: false }
      return { runId: identity.runId, executionState: active.executionState, status: state?.status === 'waiting_agent' ? 'running' : state?.status ?? 'preparing',
        events: [], cursor: state?.sequence ?? 0, hasMore: false }
    }
    const events: DesktopAgentEventPage['events'] = []
    let cursor = after
    let size = 0
    for await (const event of store.iterateEventsAfter(identity, after)) {
      // 子任务报告属于应用内会话，IM 投递只读取主 Agent 的回复与工具状态。
      const displayEvent = imDelivery && event.type === 'round_start' && Array.isArray(event.payload.subagentDisplays)
        ? { ...event, payload: { ...event.payload, subagentDisplays: [] } } : event
      const internalTool = imDelivery && (event.type === 'tool_call' || event.type === 'tool_done')
        && isImInternalDelegationTool(event.payload.name)
      const toolEvent = internalTool ? projectImDelegationTool(event) : event
      const projected: DesktopAgentEventPage['events'] = await projectAgentRunEvent(internalTool ? toolEvent : displayEvent, projection)
      if (imDelivery) {
        if (event.type === 'compaction')
          projected.push({ type: 'im_compaction', sequence: event.sequence, phase: event.payload.phase, applied: event.payload.applied,
            ...(imStream && event.payload.phase === 'started' ? { runEvent: { ...event, payload: { phase: 'started' } } } : {}) })
        else if (event.type === 'round_end' && typeof event.payload.text === 'string')
          projected.push({ type: 'im_round_end', sequence: event.sequence, text: event.payload.text })
        else if (event.type === 'final' && event.payload.status === 'failed' && event.payload.errorCode === 'insufficient_credits')
          projected.push({ type: 'im_credit_error', text: '咕咕云余额不足，请在咕咕客户端查看额度。' })
        else if (event.type === 'final' && event.payload.status === 'completed' && typeof event.payload.text === 'string')
          projected.push({ type: 'im_final_text', text: event.payload.text })
      }
      if (imStream && ['token', 'text_end', 'tool_call', 'tool_done', 'round_end', 'final', 'interaction_required', 'interaction_resolved', 'run_waiting', 'run_resumed'].includes(event.type)) {
        const { text, status, toolCallId, name } = toolEvent.payload
        const creditFailure = event.type === 'final' && status === 'failed' && event.payload.errorCode === 'insufficient_credits'
        const tool = event.type === 'tool_call' || event.type === 'tool_done'
        const display = tool && imDelivery && toolEvent.payload.display
          && typeof toolEvent.payload.display === 'object' && !Array.isArray(toolEvent.payload.display)
          ? toolEvent.payload.display as Record<string, unknown> : undefined
        const toolDisplay = display?.kind === 'tool' && display.toolCallId === toolCallId ? display : undefined
        const details = imFeishuToolDetails ? toolDisplay : undefined
        const rawInput = details?.toolInput
        const imageInput = name === 'generate_image' && rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
          ? rawInput as Record<string, unknown> : undefined
        const input = imageInput ? {
          n: typeof imageInput.n === 'number' && Number.isSafeInteger(imageInput.n) ? imageInput.n : 1,
          reference_count: Array.isArray(imageInput.reference_images) ? imageInput.reference_images.length
            : typeof imageInput.reference_count === 'number' ? imageInput.reference_count : 0,
        } : rawInput
        const streamEntry: DesktopAgentEventPage['events'][number] = { type: 'im_stream', runEvent: {
          id: event.id, identity: event.identity, sequence: event.sequence, round: event.round, type: event.type,
          payload: { ...(!creditFailure && ['token', 'text_end', 'round_end', 'final'].includes(event.type) && typeof text === 'string' ? { text } : {}),
            ...((event.type === 'final' || tool) && typeof status === 'string' ? { status } : {}),
            ...(creditFailure ? { errorCode: 'insufficient_credits' } : {}),
            ...(tool && typeof toolCallId === 'string' ? { toolCallId } : {}),
            ...(tool && typeof name === 'string' ? { name } : {}),
            ...(typeof toolDisplay?.toolDurationMs === 'number' ? { toolDurationMs: toolDisplay.toolDurationMs } : {}),
            ...(internalTool && typeof toolDisplay?.subagentTarget === 'string' ? { display: { subagentTarget: toolDisplay.subagentTarget } } : {}),
            ...(input === undefined ? {} : { input: projectPersistentToolInput(input) }),
            ...(details?.toolResult === undefined ? {} : { result: projectPersistentToolInput(details.toolResult) }) },
        } }
        // 工具结果通知必须在正文流完成后才能发送。
        if (event.type === 'tool_done' || creditFailure)
          projected.unshift(streamEntry)
        else projected.push(streamEntry)
      }
      const bytes = Buffer.byteLength(JSON.stringify(projected))
      if (size + bytes > MAX_AGENT_RESPONSE - 512) {
        if (cursor === after) throw new CoreError('storage_error', '运行事件超出桌面协议限制')
        break
      }
      events.push(...projected)
      size += bytes
      cursor = event.sequence
    }
    const state = await readState(identity)
    const hasMore = (state?.sequence ?? 0) > cursor
    if (!hasMore) {
      const reconstruction = reconstructionStatusEvent(identity, cursor, state?.status)
      if (reconstruction) events.push(...await projectAgentRunEvent(reconstruction, projection))
      else if (state?.status === 'startup_failed')
        events.push(...await projectAgentRunEvent(startupFailureEvent(identity, cursor), projection))
    }
    return { runId: identity.runId, events, cursor, status: state?.status === 'waiting_agent' ? 'running' : state?.status ?? 'preparing', hasMore }
  }
}
