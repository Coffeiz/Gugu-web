/** 历史消息可带回无法归一化的内容块，宿主按需展示。 */
export type AgentContent =
  | { type: 'text'; text: string }
  | { type: 'resource'; uri: string; title?: string }
  | { type: 'native'; kind: string; data: unknown }

export interface AgentMessage {
  id: string
  role: 'user' | 'assistant' | 'system' | 'tool'
  content: readonly AgentContent[]
  nativeId?: string
  createdAt?: string
}

export type AgentRunEvent =
  | { type: 'message.delta'; messageId: string; text: string }
  | { type: 'message.completed'; message: AgentMessage }
  | { type: 'tool.updated'; toolId: string; title: string; status: 'running' | 'completed' | 'failed' }
  | { type: 'permission.requested'; requestId: string; title: string }
  | { type: 'run.completed' }
  | { type: 'run.failed'; code: string }
  | { type: 'run.unknown' }
