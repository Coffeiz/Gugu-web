import type { ChatMessage } from '../chatTypes'

export function steerSyncKey(runId: string, key: number) {
  return `client:steer:${runId}:${key}`
}

// 同一会话的队列快照只保留 steering 标志，历史回填时从持久消息身份恢复关联。
export function steeredMessages(messages: readonly ChatMessage[]) {
  const index = new Map<number, ChatMessage>()
  for (const message of messages) {
    if (message.role !== 'user') continue
    const id = message.clientMessageId ?? message._syncKey?.replace(/^client:/, '')
    const match = id?.match(/^steer:(.+):(\d+)$/)
    if (match) index.set(Number(match[2]), message)
  }
  return index
}
