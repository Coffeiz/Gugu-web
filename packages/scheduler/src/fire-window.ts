export const timerFireToleranceMs = 1_000
export const localClaimWindowMs = 120_000

/** 到期检查为仍可认领的最后一次触发保留窗口。 */
export function expiredBefore(now: number, claimWindowMs: number): number {
  return now - claimWindowMs - 1
}

/** 手动执行要求任务仍在有效期，已认领的计划执行以触发时间为准。 */
export function isScheduledTaskWithinEnd(
  kind: string, endAt: number | null, now: number, fireAt?: number,
): boolean {
  return kind === 'once' || endAt === null || (fireAt === undefined ? now < endAt : fireAt <= endAt)
}
