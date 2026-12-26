/** 只按指针位置选择最近的可用刻度，不叠加松手速度。 */
export function nearestTick(raw: number, count: number) {
  return Math.max(0, Math.min(count - 1, Math.round(raw)))
}

/** 中点前允许偏离中心最多 0.1 格，跨过中点后由弹簧拉向下一格。 */
export function tickPreview(raw: number, count: number) {
  const bounded = Math.max(0, Math.min(count - 1, raw))
  const tick = nearestTick(bounded, count)
  return tick + (bounded - tick) * 0.2
}

/** 日期滑条和推理强度使用相同的阻尼和停止阈值。 */
export function springStep(position: number, velocity: number, target: number, deltaMs: number) {
  const elapsed = Math.min(1 / 30, Math.max(1 / 240, deltaMs / 1000))
  velocity += (260 * (target - position) - 32 * velocity) * elapsed
  position += velocity * elapsed
  return { position, velocity, moving: Math.abs(target - position) > 0.002 || Math.abs(velocity) > 0.02 }
}
