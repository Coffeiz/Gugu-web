import { isSubagentTool, readImageGenerationOutcome, resolveToolDisplayLabel, subagentDisplayName, subagentResult, subagentToolTarget, toolDisplayIdentity } from '@gugu/core/agent/sessions/tool-labels'
import { describeShellActivity } from '@gugu/core/agent/shell-activity'
import type { ImageGenerationState } from '@/components/common/models/ImageGenerationStatus.vue'
import type { ChatMessage } from '../../chatTypes'

export function formatToolDuration(elapsed?: number) {
  if (elapsed == null || !Number.isFinite(elapsed) || elapsed < 0) return ''
  if (elapsed < 1000) return `${Math.min(999, Math.round(elapsed))}ms`
  const totalSeconds = Math.round(elapsed / 1000)
  if (totalSeconds < 60) return `${totalSeconds}s`
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor(totalSeconds / 60) % 60
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  return hours
    ? `${hours}h${String(minutes).padStart(2, '0')}m${seconds}s`
    : `${minutes}m${seconds}s`
}

export function toolGroupElapsedMs(tools: readonly ChatMessage[]) {
  let start = Infinity
  let end = -Infinity
  for (const tool of tools) {
    const created = Date.parse(tool._createdAt ?? '')
    const updated = Date.parse(tool._updatedAt ?? '')
    if (!Number.isFinite(created) || !Number.isFinite(updated) || updated < created)
      return tools.length === 1 ? tool.toolDurationMs : undefined
    start = Math.min(start, created)
    end = Math.max(end, updated)
  }
  return tools.length ? end - start : undefined
}

export function imageGenerationCallKey(message: ChatMessage, callId?: string) {
  return callId && message.runId && message.roundId
    ? JSON.stringify([message.runId, message.roundId, callId]) : undefined
}

export function projectChatRows(messages: readonly ChatMessage[]) {
  const rows: { msg: ChatMessage; messageIndex: number; tools?: ChatMessage[]; elapsedMs?: number }[] = []
  const rowIndexByMessageIndex: number[] = []
  const runs = new Map<string, { user?: ChatMessage; last: ChatMessage; lastToolRow?: number; splitAtImage?: boolean }>()
  const creditFailures = new Map<string, NonNullable<ChatMessage['runOutcome']>>()
  const lastRunMessage = new Map<string, number>()
  const imageResultKeys = new Set<string>()
  const imageGenerationRatios = new Map<string, number>()
  for (const [index, msg] of messages.entries()) {
    if (msg.role === 'ai' && msg.files?.length) {
      const key = imageGenerationCallKey(msg, msg.generatedImageToolCallId)
      if (key) imageResultKeys.add(key)
    }
    if (msg.role === 'tool' && msg.toolName === 'generate_image') {
      const key = imageGenerationCallKey(msg, msg.toolCallId)
      const ratio = toolImageGenerationAspectRatio(msg)
      if (key && ratio !== undefined) imageGenerationRatios.set(key, ratio)
    }
    if (!msg.runId) continue
    lastRunMessage.set(msg.runId, index)
    if (msg.role === 'user' && msg.runOutcome?.errorCode === 'insufficient_credits')
      creditFailures.set(msg.runId, msg.runOutcome)
  }
  const shownSubagentOutputs = new Set<string>()
  const subagentNames = new Map<string, string>()
  const subagentStartedAt = new Map<string, number>()
  for (const msg of messages) {
    if (msg.role !== 'tool' || msg.toolName !== 'agent_message') continue
    const receipt = subagentResult(msg.toolResult)
    if (receipt?.action !== 'spawn') continue
    const run = subagentResult(receipt.run)
    if (typeof run?.childId !== 'string' || typeof run.agentId !== 'string' || !run.agentId.trim()) continue
    subagentNames.set(run.childId, subagentDisplayName(run.agentId))
    const startedAt = Date.parse(typeof run.updatedAt === 'string' ? run.updatedAt : msg.toolStartedAt ?? msg._createdAt ?? '')
    if (Number.isFinite(startedAt)) subagentStartedAt.set(run.childId, startedAt)
  }
  let openGroupIndex: number | undefined
  for (const [messageIndex, msg] of messages.entries()) {
    const run = msg.runId ? runs.get(msg.runId) ?? { last: msg } : undefined
    if (msg.runId && run) {
      runs.set(msg.runId, run)
      run.last = msg
      if (msg.role === 'user') run.user = msg
    }
    const creditFailure = msg.runId && creditFailures.get(msg.runId)
    // 历史回填后以持久化终态为准，也不为模型的空助手占位创建消息行。
    if (msg.role === 'ai' && !msg.text.trim() && !msg.html?.trim()
      && !msg.files?.length && !msg.linkButtons?.buttons.length && !msg.references?.length
      && (!msg.runOutcome || (creditFailure && msg.runOutcome.errorCode === 'insufficient_credits'))) {
      rowIndexByMessageIndex.push(Math.max(0, rows.length - 1))
    } else if (msg.role === 'tool') {
      const output = readSubagentOutput(msg)
      if (msg.toolName === 'subagent_result') {
        rowIndexByMessageIndex.push(Math.max(0, rows.length - 1))
      } else {
        let groupIndex = openGroupIndex
        const group = groupIndex === undefined ? undefined : rows[groupIndex]
        const sameRun = group && group.msg.runId === msg.runId
        const followsImage = sameRun && group.tools?.at(-1)?.toolName === 'generate_image'
        // 生图卡是可见的时间线边界。下个工具到达前，保留当前组的执行状态。
        if (groupIndex === undefined || !sameRun || followsImage) {
          if (run && followsImage) run.splitAtImage = true
          groupIndex = rows.length
          rows.push({ msg, messageIndex, tools: [] })
        }
        openGroupIndex = groupIndex
        rows[groupIndex]!.tools!.push(msg)
        rowIndexByMessageIndex.push(groupIndex)
        if (run) run.lastToolRow = groupIndex
      }
      if (output && !shownSubagentOutputs.has(output.key)) {
        shownSubagentOutputs.add(output.key)
        if (msg.toolName === 'subagent_result') rowIndexByMessageIndex[messageIndex] = rows.length
        const startedAt = subagentStartedAt.get(output.childId)
        const endedAt = Date.parse(msg._updatedAt ?? msg._createdAt ?? '')
        const subagentElapsedMs = startedAt !== undefined && Number.isFinite(endedAt) && endedAt >= startedAt
          ? endedAt - startedAt : undefined
        rows.push({
          messageIndex,
          msg: { id: -msg.id, role: 'member', subagentOutput: true, speakerLabel: subagentNames.get(output.childId),
            ...(subagentElapsedMs !== undefined ? { subagentElapsedMs } : {}), text: output.text, time: msg.time },
        })
        openGroupIndex = undefined
      }
    } else {
      rowIndexByMessageIndex.push(rows.length)
      rows.push({ msg: msg.role === 'user' && msg.runId && creditFailures.has(msg.runId)
        ? { ...msg, runOutcome: undefined } : msg, messageIndex })
      openGroupIndex = undefined
    }
    if (msg.runId && creditFailure && lastRunMessage.get(msg.runId) === messageIndex && run?.user) {
      rows.push({ msg: { id: -run.user.id, role: 'ai', text: '', time: '', runOutcome: creditFailure }, messageIndex })
      openGroupIndex = undefined
    }
  }
  for (const { user, last, lastToolRow, splitAtImage } of runs.values()) {
    if (splitAtImage || lastToolRow === undefined || !user || user.runOutcome || last.role !== 'ai' || last.streaming) continue
    const start = Date.parse(user._createdAt ?? '')
    const end = Date.parse(last._completedAt ?? last._updatedAt ?? '')
    const elapsed = end - start
    if (Number.isFinite(elapsed) && elapsed >= 0) rows[lastToolRow]!.elapsedMs = elapsed
  }
  return { rows, rowIndexByMessageIndex, openGroupIndex, subagentNames, imageResultKeys, imageGenerationRatios }
}

export function shellActivityForMessage(msg: Pick<ChatMessage, 'toolName' | 'toolInput' | 'toolResult' | 'shellActivity'>) {
  return msg.toolName === 'shell' ? describeShellActivity(msg.toolInput, msg.toolResult) ?? msg.shellActivity : undefined
}

export const toolStatusKeys = {
  queued: 'toolQueued', running: 'toolRunning', waiting: 'toolWaiting', success: 'toolDone', error: 'toolFailed',
  deferred: 'toolDeferred', skipped: 'toolSkipped', cancelled: 'toolCancelled', stopped: 'toolStopped', unknown: 'toolResultUnknown',
} as const

export function toolImageGenerationState(tool: ChatMessage, waitingForImage = false): ImageGenerationState | undefined {
  if (tool.toolName !== 'generate_image') return
  switch (tool.toolStatus) {
    case 'queued':
    case 'waiting':
    case 'running':
    case 'cancelled':
    case 'unknown':
      return tool.toolStatus
    case 'stopped':
    case 'deferred':
    case 'skipped':
      return 'stopped'
    case 'success':
    case 'error': {
      const outcome = tool.imageGenerationOutcome ?? readImageGenerationOutcome(tool.toolResult)
        ?? (tool.toolStatus === 'success' ? 'completed' : 'failed')
      // 保持实时占位，直到附件接手淡出。工具成功与附件可能在不同帧到达。
      return outcome === 'completed' ? (waitingForImage ? 'running' : undefined) : outcome
    }
    default:
      return 'running'
  }
}

export function toolImageGenerationAspectRatio(tool: ChatMessage): number | undefined {
  const input = toolActivityIdentity(tool).input
  if (!input || typeof input !== 'object') return
  const args = input as Record<string, unknown>
  for (const value of [args.size, args.aspect_ratio]) {
    if (typeof value !== 'string') continue
    const match = /^(\d{1,8})[x:](\d{1,8})$/u.exec(value)
    if (!match) continue
    const ratio = Number(match[1]) / Number(match[2])
    if (ratio >= 1 / 3 && ratio <= 3) return ratio
  }
}

export type ToolActivityRow = Pick<ChatMessage, 'toolName' | 'toolDisplayName' | 'toolInput' | 'toolResult' | 'shellActivity'
  | 'shellDescription' | 'toolLabel' | 'toolLabelOverride' | 'toolStatus' | 'toolDurationMs'>

export function toolHasNoMatches(msg: ToolActivityRow) {
  return msg.toolStatus === 'error' && shellActivityForMessage(msg)?.noMatches === true
}

const visibleSubagentLimit = 20

export const subagentStatusKeys = {
  queued: 'toolQueued', running: 'toolRunning', waiting: 'toolWaiting', completed: 'toolDone',
  partial: 'subagentPartial', failed: 'toolFailed', cancelled: 'toolCancelled',
} as const

export function projectSubagentRound(value: unknown) {
  const round = subagentResult(value)
  if (typeof round?.number !== 'number') return
  const messages = Array.isArray(round.messages) ? round.messages.filter((text): text is string => typeof text === 'string') : []
  const tools = Array.isArray(round.toolCalls) ? round.toolCalls.flatMap((value): ToolActivityRow[] => {
    const tool = subagentResult(value)
    if (typeof tool?.name !== 'string') return []
    return [{
      toolName: tool.name,
      toolStatus: typeof tool.status === 'string' && Object.hasOwn(toolStatusKeys, tool.status)
        ? tool.status as keyof typeof toolStatusKeys : 'unknown',
      toolDurationMs: typeof tool.elapsedMs === 'number' ? tool.elapsedMs : undefined,
      shellDescription: typeof tool.shellDescription === 'string' ? tool.shellDescription : undefined,
      toolLabelOverride: typeof tool.toolLabelOverride === 'string' ? tool.toolLabelOverride : undefined,
    }]
  }) : []
  return { number: round.number, messages, tools }
}

export function projectSubagentStatuses(messages: readonly ChatMessage[]) {
  const agents = new Map<string, {
    id: string; name?: string; parentRunId?: string; status: keyof typeof subagentStatusKeys
    round?: ReturnType<typeof projectSubagentRound>
    finalMessage?: string
  }>()
  for (const msg of messages) {
    if (msg.role !== 'tool' || (!isSubagentTool(msg.toolName) && msg.toolName !== 'subagent_result')) continue
    const result = subagentResult(msg.toolResult)
    if (!result) continue
    const runs = Array.isArray(result.runs) ? result.runs : [result.run ?? result]
    for (const value of runs) {
      const run = subagentResult(value)
      const id = run?.childId
      const status = result.started === true ? 'queued' : run?.status
      if (typeof id !== 'string' || typeof status !== 'string' || !Object.hasOwn(subagentStatusKeys, status)) continue
      const agentId = run?.agentId
      const prior = agents.get(id)
      const name = typeof agentId === 'string' ? subagentDisplayName(agentId) : prior?.name
      const latest = projectSubagentRound(Array.isArray(result.rounds) ? result.rounds.at(-1) : result.round)
      const continuing = result.started === true || result.action === 'spawn' && prior?.status !== status
      let round = continuing ? undefined : prior?.round
      if (latest && (!round || latest.number >= round.number)) round = latest
      const finalMessage = typeof result.finalMessage === 'string'
        ? result.finalMessage.slice(0, 1200)
        : continuing ? undefined : prior?.finalMessage
      // Map 按最近一次状态更新排序，而不是按首次派发排序。
      agents.delete(id)
      agents.set(id, { id, status: status as keyof typeof subagentStatusKeys, name, parentRunId: msg.runId ?? prior?.parentRunId, round, finalMessage })
    }
  }
  const recent = [...agents.values()].reverse().map(agent => ({
    ...agent,
    active: agent.status === 'queued' || agent.status === 'running' || agent.status === 'waiting',
    labelKey: 'chatUi.' + subagentStatusKeys[agent.status],
  }))
  return [...recent.filter(agent => agent.active),
    ...recent.filter(agent => !agent.active)].slice(0, visibleSubagentLimit)
}

export function needsSubagentDetails(msg: ChatMessage) {
  if (msg.role === 'tool' && isSubagentTool(msg.toolName) && msg.toolName !== 'agent_wait') return msg.toolResult === undefined
  if (msg.role !== 'tool' || (msg.toolName !== 'agent_wait' && msg.toolName !== 'subagent_result')) return false
  if (msg.toolResult === undefined) return true
  const result = subagentResult(msg.toolResult)
  return result?.alreadyDelivered === true && typeof result.finalMessage !== 'string'
}

function readSubagentOutput(msg: ChatMessage) {
  if (msg.toolName !== 'agent_wait' && msg.toolName !== 'subagent_result') return
  const result = subagentResult(msg.toolResult)
  if (typeof result?.childId !== 'string' || !/^[a-f0-9]{8}$/.test(result.childId)
      || typeof result.finalMessage !== 'string' || !result.finalMessage.trim()) return
  return { key: `${msg.runId ?? msg.id}:${result.childId}`, childId: result.childId, text: result.finalMessage }
}

export function toolActivityLabel(
  msg: ToolActivityRow,
  translate: (key: string, values?: Record<string, string>) => string,
  exists: (key: string) => boolean,
  subagentNames?: ReadonlyMap<string, string>,
) {
  const { name, input: toolInput } = toolActivityIdentity(msg)
  if (isSubagentTool(name)) {
    const target = subagentToolTarget(toolInput, msg.toolResult, subagentNames)
    if (target) return translate(`toolNames.${name}_target`, { target })
  }
  return resolveToolDisplayLabel({
    name, input: toolInput, shellDescription: msg.shellDescription,
    override: msg.toolLabelOverride, label: msg.toolLabel,
  }, key => exists(`toolNames.${key}`) ? translate(`toolNames.${key}`) : undefined, translate('chatUi.toolCall'))
}

export function toolActivityIdentity(msg: Pick<ToolActivityRow, 'toolName' | 'toolDisplayName' | 'toolInput'>) {
  return toolDisplayIdentity(msg.toolInput === undefined ? msg.toolDisplayName ?? msg.toolName : msg.toolName, msg.toolInput)
}
