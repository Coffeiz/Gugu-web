/** 前台命令支持小数秒，后台任务按整秒保存到两种数据库。 */
export const syncTimeout = { minimum: 0.1, maximum: 1800, default: 180 } as const
export const backgroundTimeout = { minimum: 1, maximum: 7200, default: 3600 } as const

export function validBackgroundTimeout(seconds: number): boolean {
  return Number.isInteger(seconds) && seconds >= backgroundTimeout.minimum && seconds <= backgroundTimeout.maximum
}
