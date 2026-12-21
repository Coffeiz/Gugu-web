/** 刻度附近减速，在相邻刻度的中点保持连续。 */
export function magneticPosition(banded: number, last: number) {
  const lower = Math.floor(banded)
  if (lower >= last) return banded
  const progress = banded - lower
  const detent = progress * progress * progress * (progress * (progress * 6 - 15) + 10)
  return lower + detent
}

/** 日期滑条和推理强度使用相同的阻尼和停止阈值。 */
export function springStep(position: number, velocity: number, target: number, deltaMs: number) {
  const elapsed = Math.min(1 / 30, Math.max(1 / 240, deltaMs / 1000))
  velocity += (260 * (target - position) - 32 * velocity) * elapsed
  position += velocity * elapsed
  return { position, velocity, moving: Math.abs(target - position) > 0.002 || Math.abs(velocity) > 0.02 }
}
