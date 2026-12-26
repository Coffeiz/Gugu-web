/** 会话级索引任务保留入队前的水位，用于撤回本次压缩覆盖的旧消息。 */
export function sessionIndexTarget(value: string | null) {
  const match = value?.match(/^([1-9]\d*):session:(\d+)$/u)
  if (!match) return null
  const sessionId = match[1]!
  const baseline = Number(match[2])
  if (!Number.isSafeInteger(Number(sessionId)) || !Number.isSafeInteger(baseline))
    throw new Error('会话索引范围无效')
  return { sessionId, baseline }
}
