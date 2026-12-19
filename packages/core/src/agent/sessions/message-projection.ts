import { projectEmailComposeReceipt } from '../interactions/email-compose.js'
import { projectToolDisplayFields, readImageGenerationOutcome, toolDisplayIdentity, viewedImage } from './tool-labels.js'
import { describeShellActivity } from '../shell-activity.js'
import { replacePlatformMentionIds, sanitizeMediaPayload } from '../context/messages/index.js'

export interface AgentMessageProjectionRow {
  id: number
  role: string
  content: string
  is_display_body: boolean
  agent_message?: unknown
  display_timeline: unknown
  has_display_timeline: boolean
  files?: unknown
  created_at: Date | string
  run_id: string | null
  round_id: string | null
  client_message_id?: string | null
  quoted_text?: string | null
  references_json?: unknown
  platform_user_id?: string | null
  platform_user_name?: string | null
  platform_bot_user_id?: string | null
  run_outcome?: unknown
  im_platform_sent_ms?: number | string | null
  im_event_received_ms?: number | string | null
}

export function agentMessageSource(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const block = value as Record<string, unknown>
  if (block.type !== 'agent-message' || typeof block.from_session_id !== 'number'
    || !Number.isSafeInteger(block.from_session_id) || block.from_session_id < 1) return undefined
  return {
    from_session_id: block.from_session_id,
    from_session_title: typeof block.from_session_title === 'string' ? block.from_session_title : '',
    from_message_id: typeof block.from_message_id === 'number' && Number.isSafeInteger(block.from_message_id) && block.from_message_id > 0 ? block.from_message_id : null,
    sent_at: typeof block.sent_at === 'string' ? block.sent_at : null,
  }
}

function normalizeQqAttachmentPlaceholders(text: string, files: unknown, quoted = false): string {
  if (!text || !Array.isArray(files) || files.length === 0) return text
  let changed = false
  const normalized = text.replace(
    /<attachmentType="([A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+)",attachmentIndex=(\d+),description="[^"]*">/g,
    (placeholder, expectedMime: string, rawIndex: string) => {
      const index = Number(rawIndex)
      if (!Number.isSafeInteger(index) || index >= files.length) return placeholder
      const attachment = files[index]
      if (!attachment || typeof attachment !== 'object' || Array.isArray(attachment)) return placeholder
      const record = attachment as Record<string, unknown>
      if (record.quoted !== quoted) return placeholder
      const rawMime = record.content_type || record.mime || record.type || ''
      const actualMime = String(rawMime).split(';', 1)[0]!.trim().toLowerCase()
      if (actualMime !== expectedMime.toLowerCase()) return placeholder
      changed = true
      return ''
    },
  )
  return changed ? normalized.trim() : text
}

function projectAgentTimelineEvent(raw: unknown, messageId: number, index: number): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const item = sanitizeMediaPayload(raw) as Record<string, unknown>
  const event = Object.fromEntries(Object.entries(item).filter(([key]) =>
    !(item.kind === 'tool' && (key === 'toolInput' || key === 'toolResult')),
  ))
  const shellActivity = item.kind === 'tool' && item.toolName === 'shell'
    ? describeShellActivity(item.toolInput, item.toolResult) : undefined
  const tool = item.kind === 'tool' && typeof item.toolName === 'string'
    ? projectToolDisplayFields({ toolName: item.toolName, toolInput: item.toolInput, shellDescription: item.shellDescription }) : undefined
  const sendResult = tool?.name === 'session_send' && item.toolResult && typeof item.toolResult === 'object'
    ? item.toolResult as Record<string, unknown> : null
  const sessionSendReceipt = sendResult && typeof sendResult.target_session_id === 'number'
    && Number.isSafeInteger(sendResult.target_session_id) && sendResult.target_session_id > 0
    && typeof sendResult.message_id === 'number' && Number.isSafeInteger(sendResult.message_id) && sendResult.message_id > 0
    ? { target_session_id: sendResult.target_session_id, message_id: sendResult.message_id } : undefined
  const emailReceipt = tool?.name === 'send_email' ? projectEmailComposeReceipt(item.toolResult) : undefined
  const imageGenerationOutcome = tool?.name === 'generate_image' ? readImageGenerationOutcome(item.toolResult) : undefined
  const image = tool?.name === 'view_media' && item.toolStatus === 'success'
    ? viewedImage(toolDisplayIdentity(String(item.toolName), item.toolInput).input, item.toolResult) : undefined
  const shellDescription = tool?.shellDescription
  return {
    ...event,
    ...(tool?.name && tool.name !== item.toolName ? { toolDisplayName: tool.name } : {}),
    ...(image ? { viewedImage: image } : {}),
    ...(sessionSendReceipt ? { sessionSendReceipt } : {}),
    ...(emailReceipt ? { toolResult: emailReceipt } : {}),
    ...(imageGenerationOutcome ? { imageGenerationOutcome } : {}),
    ...(shellDescription ? { shellDescription } : {}),
    ...(shellActivity ? { shellActivity } : {}),
    id: `${messageId}:${index}`,
    messageId,
    timelineOrder: item.timelineOrder,
    createdAt: item.createdAt,
    ...(item.kind === 'tool' && ('toolInput' in item || 'toolResult' in item)
      ? { detailsAvailable: true, detailSource: { kind: 'timeline', messageId, index } }
      : {}),
  }
}

/** 仅将可见时间线投影给 UI；工具输入/输出由详情接口按 owner 单独读取。 */
export function projectAgentTimelineEvents(
  messages: Array<{ id: number; displayTimeline: unknown }>,
): unknown[] {
  return messages.flatMap(message => Array.isArray(message.displayTimeline)
    ? message.displayTimeline.flatMap((raw, index) => {
      const event = projectAgentTimelineEvent(raw, message.id, index)
      return event ? [event] : []
    })
    : [])
}

/** 只返回展示正文，不把 canonical 正文或原始时间线泄漏到历史消息 DTO。 */
export function projectAgentMessageBodies(
  messages: AgentMessageProjectionRow[],
  source?: string,
) {
  return projectAgentMessageBodiesWithMentions(messages, source, new Map())
}

/** 组装历史恢复字段，并按会话的时间、QQ 附件和群聊提及规则投影。 */
export function projectAgentMessageBodiesWithMentions(
  messages: AgentMessageProjectionRow[],
  source: string | undefined,
  mentionNames: ReadonlyMap<string, string>,
) {
  return messages.flatMap((message) => {
    if (!message.is_display_body || (message.has_display_timeline && message.display_timeline !== null))
      return []
    const files = message.files ?? []
    const normalizedContent = typeof message.content === 'string' && source === 'qq'
      ? normalizeQqAttachmentPlaceholders(message.content, files)
      : message.content
    const normalizedQuotedText = typeof message.quoted_text === 'string' && source === 'qq'
      ? normalizeQqAttachmentPlaceholders(message.quoted_text, files, true)
      : message.quoted_text ?? null
    const content = typeof normalizedContent === 'string'
      ? replacePlatformMentionIds(normalizedContent, mentionNames) ?? normalizedContent
      : normalizedContent
    const quotedText = typeof normalizedQuotedText === 'string'
      ? replacePlatformMentionIds(normalizedQuotedText, mentionNames)
      : normalizedQuotedText
    const platformSentAt = Number(message.im_platform_sent_ms)
    const eventReceivedAt = Number(message.im_event_received_ms)
    const occurredAt = platformSentAt > 0
      ? new Date(platformSentAt).toISOString()
      : eventReceivedAt > 0
        ? new Date(eventReceivedAt).toISOString()
        : new Date(message.created_at).toISOString()
    return [{
      id: message.id,
      role: message.role,
      clientMessageId: message.client_message_id ?? null,
      ...(message.role === 'user' ? { agentMessage: agentMessageSource(message.agent_message) } : {}),
      timelineOrder: message.id * 1_000_000,
      content,
      files,
      references: message.references_json ?? [],
      quotedText,
      platformUserId: message.platform_user_id ?? null,
      platformUserName: message.platform_user_name ?? null,
      platformBotUserId: message.platform_bot_user_id ?? null,
      runOutcome: message.run_outcome ?? null,
      runId: message.run_id,
      roundId: message.round_id,
      createdAt: new Date(message.created_at).toISOString(),
      occurredAt,
      ...(message.has_display_timeline ? { timelineOmitted: true } : {}),
    }]
  })
}
