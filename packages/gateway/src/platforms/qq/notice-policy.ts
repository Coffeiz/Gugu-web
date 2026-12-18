import type { QqTarget } from './sender.js'

export type QqNoticeKind = 'reply' | 'intermediate' | 'tool' | 'compaction'

/** 原始消息 ID 由宿主按会话范围读取，过程通知优先使用被动回复，发送时再检查时效。 */
export function resolveQqNoticeTarget(kind: QqNoticeKind, originalMessageId?: string, receivedAtMs?: number) {
  if (kind === 'compaction') return { mode: 'active' as const }
  if (!originalMessageId?.trim()) return { mode: 'rejected' as const }
  return { mode: 'passive' as const, messageId: originalMessageId,
    ...(kind === 'intermediate' || kind === 'tool' ? { processNotice: { kind, receivedAtMs } } : {}) }
}

const qqPassiveWindowMs = 60 * 60_000

// 每个发送器绑定一个机器人。给正文与交互留出余量，超量时仅记录同一入站消息的次数，
// 随下一条工具回执合并展示，不缓存正文或在任务结束后补发过时通知。
export function createQqNoticePolicy() {
  const exhausted = new Map<string, number>()
  const windows = new Map<string, number[]>()
  const batches = new Map<string, { count: number; last: number }>()
  let sweepAt = 0
  const keyOf = (target: QqTarget) => [target.chatType, target.id, target.messageId].join(':')
  function markExhausted(target: QqTarget) {
    const received = target.processNotice?.receivedAtMs
    if (received && target.messageId) exhausted.set(keyOf(target), received + qqPassiveWindowMs)
  }
  function prepare(target: QqTarget, text: string) {
    const now = Date.now()
    const received = target.processNotice?.receivedAtMs
    if (!target.messageId?.trim() || !received || !Number.isSafeInteger(received)
      || received < 0 || received > now || !text.trim()) return null
    if (now >= sweepAt) {
      for (const [key, times] of windows) if (now - times.at(-1)! >= 60_000) windows.delete(key)
      for (const [key, batch] of batches) if (now - batch.last >= qqPassiveWindowMs) batches.delete(key)
      for (const [key, expiry] of exhausted) if (now >= expiry) exhausted.delete(key)
      sweepAt = now + 60_000
    }
    const batchKey = keyOf(target)
    if (target.processNotice?.kind === 'tool') {
      const key = target.chatType + ':' + target.id
      const times = (windows.get(key) ?? []).filter(time => now - time < 60_000)
      const skipped = batches.get(batchKey)?.count ?? 0
      if (times.length >= 15) {
        batches.set(batchKey, { count: skipped + 1, last: now })
        return null
      }
      times.push(now)
      windows.set(key, times)
      batches.delete(batchKey)
      if (skipped) text += ` (+${skipped})`
    }
    if (now - received >= qqPassiveWindowMs || (exhausted.get(batchKey) ?? 0) > now)
      target = { ...target, messageId: undefined, processNotice: undefined }
    return { target, text }
  }
  return { prepare, markExhausted }
}
