import { localClaimWindowMs } from './fire-window.js'
import { nextCronFire } from './cron.js'
import { nextIntervalFire } from './interval.js'
export interface RepeatingSchedule {
  id: string
  kind: 'cron' | 'interval'
  cron: string
  intervalMinutes: number | null
  createdAt: number
  startAt: number | null
  endAt: number | null
}

/** 计算严格晚于指定时刻的触发；无匹配时等待下一次 reconcile。 */
export function nextRepeatingFire(task: RepeatingSchedule, after: number): number | null {
  const lower = Math.max(after + 1, task.startAt ?? -Infinity)
  if (task.kind === 'interval') return nextIntervalFire({ intervalMinutes: task.intervalMinutes ?? 0,
    startAt: task.startAt ?? task.createdAt, endAt: task.endAt, after: lower })
  return nextCronFire(task.cron, lower, task.endAt)
}


/** 轮询只补领窗口内尚未认领的周期触发；修改计划前的触发不会补跑。 */
export function nextClaimableRepeatingFire(
  task: RepeatingSchedule, now: number, lastRunAt: number | null, updatedAt: number | null,
  claimWindowMs = localClaimWindowMs,
): number | null {
  const lower = Math.max((lastRunAt ?? 0) + 1, updatedAt ?? 0, now - claimWindowMs)
  const endAt = Math.min(task.endAt ?? now, now)
  if (lower > endAt) return null
  return nextRepeatingFire({ ...task, endAt }, lower - 1)
}
