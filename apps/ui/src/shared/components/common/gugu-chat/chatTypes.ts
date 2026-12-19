import type { SelectionSnapshot } from '../selection/selectionDraft'
/** Agent ask_user 选择卡的协议保留 ID；系统确认卡不会生成这个选项。 */
export interface ChatQuestion {
  id: string
  title: string
  body?: string
  options?: { id: string; label: string }[]
  selection_mode?: 'single' | 'multiple'
}

export type ChatQuestionAnswer = { question_id: string; option_ids?: string[]; text?: string }

export const CUSTOM_REPLY_OPTION_ID = '__custom_reply__'
export type InteractionAnswerMode = 'inline' | 'composer'

// 聊天气泡的完整字段集合（TS 转换新增）：字段来自不同代码路径按需附加（默认问候/流式回复/
// 历史消息回填/用户发送各自只带自己用得上的那几个），松散 interface 如实反映这个既有形状，
// 不强行收紧成必填。
export interface ChatEmailCompose {
  enabled: true
  canDraft: boolean
  account?: string
  sender: string
  senderName: string
  recipient: string
  recipientName?: string
  format?: 'plain' | 'html' | 'template'
  templateHtml?: string
  submittedAction?: 'send' | 'draft'
  cc?: string
  bcc?: string
  subject: string
  text: string
  accounts: { id: string; email: string; name: string }[]
  attachments: string[]
}

export interface ChatMessage {
  id: number
  /** 仅用于从 API 恢复工具/交互时间线，不参与发送。 */
  _createdAt?: string
  /** 助手 round 的完成时间；长流完成后按该时刻定位最终消息。 */
  _completedAt?: string
  _updatedAt?: string
  /** 持久化/实时统一的时间线顺序；旧消息缺失时回退到 createdAt。 */
  _timelineOrder?: number
  /** 持久化消息/事件的去重身份，仅用于跨端增量同步。 */
  _syncKey?: string
  /** 客户端发送身份；乐观消息与服务端历史用它保持同一实体。 */
  clientMessageId?: string
  dbId?: number
  role: string
  text: string
  html?: string | null
  files?: ChatFile[]
  agentMessage?: { from_session_id: number; from_session_title: string; from_message_id: number | null; sent_at: string | null }
  sessionSendReceipt?: { target_session_id: number; message_id: number }
  generatedImageToolCallId?: string
  references?: ChatReference[]
  /** send_link_buttons 的 Web 渲染（PRD-LLM-24）：URL 均经服务端安全校验。 */
  linkButtons?: { message: string; buttons: { id: string; label: string; url: string }[] }
  quotedText?: string
  time: string
  streaming?: boolean
  // 群聊消息的发言人标注：ai 不用管；owner 自己发的不用管（右侧气泡不署名）；
  // 群里其他成员填 platformUserName，气泡渲染在左侧并显示这个名字。
  speakerLabel?: string
  platformUserId?: string | null
  _greeting?: boolean
  _greetAnimated?: boolean
  _greetFull?: string
  // Agent 交互协议：工具调用作为独立消息行展示，不混入助手正文。
  runId?: string
  roundId?: string
  /** 生成失败/中断的持久化展示状态；独立于模型可见正文。 */
  runOutcome?: {
    status: 'failed' | 'interrupted'
    runId?: string
    errorCode?: string
    message?: string
    messageKey?: string
    messageParams?: Record<string, string | number | boolean>
    completedAt?: string
  }
  subagentOutput?: boolean
  /** 子 Agent 从派单到结果返回的实际墙钟用时。 */
  subagentElapsedMs?: number
  toolCallId?: string
  toolName?: string
  toolDisplayName?: string
  toolLabel?: string
  shellDescription?: string
  shellActivity?: import('@gugu/core/agent/shell-activity').ShellActivity
  toolLabelOverride?: string
  _replayedTool?: boolean
  toolStatus?: 'queued' | 'running' | 'waiting' | 'success' | 'error' | 'skipped' | 'cancelled' | 'stopped' | 'unknown'
  toolInput?: unknown
  toolResult?: unknown
  viewedImage?: ChatFile & { reference?: string }
  imageGenerationOutcome?: 'completed' | 'partial' | 'failed' | 'unknown'
  /** 历史工具详情在首次展开时由服务端按归属读取。 */
  toolDetailsAvailable?: boolean
  _toolDetailsLoaded?: boolean
  _toolDetailsSource?: { kind: 'timeline'; messageId: number; index: number }
  toolDurationMs?: number
  toolStartedAt?: string
  _toolStartedAt?: number
  interaction?: {
    promptId: number
    kind: string
    toolCallId?: string | null
    title: string
    body: string
    options: Array<{ id: string; label: string; token: string }>
    secretFields?: Array<{ name: string; label: string; type?: 'secret' }>
    allowTextInput?: boolean
    customInputActive?: boolean
    taskPaused?: boolean
    delegated?: boolean
    submitting?: boolean
    resolved?: boolean
    selectionMode?: 'multiple'
    questions?: ChatQuestion[]
    questionAnswers?: ChatQuestionAnswer[]
    selectedOptionIds?: string[]
    emailCompose?: ChatEmailCompose
    customAnswer?: string
    selectedOptionId?: string | null
    submissionRejected?: boolean
    responseText?: string | null
    expiresAt?: string
    expired?: boolean
  }
}

/** 当前会话里可由聊天输入框直接回答的最新待处理 Agent 交互。 */
export function findPendingTextInteractionId(
  messages: readonly ChatMessage[],
  answerMode: InteractionAnswerMode = 'composer',
): number | null {
  if (answerMode === 'inline') return null
  for (let index = messages.length - 1; index >= 0; index--) {
    const interaction = messages[index].interaction
    if (
      !interaction
      || interaction.resolved
      || interaction.expired
      || !interaction.allowTextInput
      || interaction.kind === 'confirm'
      || interaction.selectionMode === 'multiple'
    ) continue
    const hasRealOptions = interaction.options.some(option => option.id !== CUSTOM_REPLY_OPTION_ID)
    if (interaction.customInputActive || !hasRealOptions) return interaction.promptId
  }
  return null
}

// 聊天附件（暂存上传 attach_id / 文件库路径 file_path 两种来源共用的松散形状，字段来自不同
// 代码路径按需附加，参见 ChatMessage 顶部注释同理）
export interface ChatFile {
  attach_id?: string
  file_path?: string
  unavailable?: boolean
  name?: string
  ext?: string
  size?: number
  size_bytes?: number
  kind?: string
  mime?: string | null
  qq_face?: boolean
  quoted?: boolean
  duration?: number
  transcript?: string
  transcript_status?: 'completed' | 'empty' | 'failed'
  transcript_scope?: 'message'
  transcript_origin?: 'attention'
  upload?: boolean
  _thumbUrl?: string
  img_width?: number
  img_height?: number
}

/** 拖业务卡片进聊天 = @ 引用：Runtime 投放目标的共享契约（Fab/Window 注册，Composer 消费）。 */
export const CHAT_REF_SURFACE_ID = 'gugu-chat:composer-ref'
export const CHAT_REF_FAB_SURFACE_ID = 'gugu-chat:fab-ref'
export const CHAT_REF_ACCEPTS = [
  'project-card', 'file-item', 'folder-item', 'mind-canvas-object', 'mind-project-object',
] as const

/** 用户在聊天输入中选中的业务对象引用。 */
export interface ChatReference {
  type: 'project' | 'client' | 'file' | 'folder' | 'event' | 'canvas_note' | 'conversation' | 'skill' | 'mcp' | 'scheduled_task'
  // mcp 引用的 id 是 UUID 字符串，其余是 int 自增
  id: number | string
  label: string
  selection?: SelectionSnapshot
}

export function findClickedChatReference(target: EventTarget | null, references: readonly ChatReference[] = []) {
  const chip = target instanceof Element ? target.closest<HTMLElement>('.mind-ref') : null
  if (!chip) return undefined
  const matches = references.filter(item => item.type === chip.dataset.refType && String(item.id) === chip.dataset.refId)
  const label = chip.querySelector('.mind-ref-label')?.textContent
  return matches.find(item => item.label === label) ?? matches[0]
}

/** 后端持久化的单条待发消息，不包含页面态或临时预览 URL。 */
export interface QueuedMessagePayload {
  key: number
  queue_id: string
  claimed?: boolean
  steering?: boolean
  modelId?: string
  session_id?: number | null
  text: string
  attachments: ChatFile[]
  references: ChatReference[]
}

export interface ChatWorkspaceAccess {
  list(sessionId: number): Promise<{ id: number | string; name: string }[]>
  select(sessionId: number, workspaceId: number | string): Promise<unknown>
}

export type ChatSessionBadge = 'running' | 'waiting_confirmation' | 'unread'

export interface ChatSession {
  executionPhase?: 'idle' | 'running' | 'waiting_confirmation'
  id: number
  title: string
  source?: string
  chatType?: string
  workspaceName?: string | null
  goalActive?: boolean
  goalStatus?: 'active' | 'paused' | null
  filesystemAuthorized?: boolean
  filesystemAuthorizationEnabled?: boolean
  // /agent/sessions 已返回这两个 ISO 时间；侧栏用 updatedAt 显示“最后对话时间”。
  updatedAt?: string
  createdAt?: string
  isRunning?: boolean | null
  lastAssistantId?: number
}

// 共享给 GuguChat.vue 和 GuguChatSidebar.vue：函数类型 props 在 strictFunctionTypes 下
// 是逆变检查，两边必须用同一个类型别名，不能一边 ImPlatformKey 一边收窄成 string。
export type ImPlatformKey = 'feishu' | 'qq' | 'wechat' | 'telegram'

export interface ChatStatusItem { kind: 'text' | 'dots' | 'hide' | 'compaction' | 'model'; label?: string }
