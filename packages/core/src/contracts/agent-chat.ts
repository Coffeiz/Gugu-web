import { z } from 'zod'

/** 聊天入口共用的标识和语言约束。各宿主自行处理缺省值。 */
export const agentChatClientMessageIdSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9:_-]+$/)
export const agentChatLocaleSchema = z.enum(['zh-CN', 'ja-JP', 'en-US'])
export const agentChatRunIdSchema = z.string().min(1).max(128).regex(/^[A-Za-z0-9:_-]+$/)

/** UI 事件信封。持久 Run 事件须经过投影后才能送给客户端。 */
export interface AgentChatEvent {
  type: string
  [key: string]: unknown
}

/** 即时命令可没有 Run，续看也可能没有原始用户消息 ID。 */
export const agentChatSessionReceiptSchema = z.object({
  type: z.literal('session_id'),
  session_id: z.number().int().positive(),
  user_message_id: z.number().int().positive().optional(),
  run_id: agentChatRunIdSchema.optional(),
  client_message_id: agentChatClientMessageIdSchema.optional(),
})
export type AgentChatSessionReceipt = z.infer<typeof agentChatSessionReceiptSchema>
export type AgentChatRunReceipt = AgentChatSessionReceipt & {
  user_message_id: number
  run_id: string
}
