import { onBeforeUnmount, ref } from 'vue'
import { springStep } from '@/utils/scrubberMotion'

/** 输入以刻度为单位。跨过中点才换档，同一目标连续收到指针事件时保持原弹簧。 */
export function useScrubberSnap(initial: number, onPosition?: (value: number) => void) {
  const position = ref(initial)
  let frame = 0
  let generation = 0
  let target = initial
  let velocity = 0
  let settled: (() => void) | undefined

  function stop() {
    generation++
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    velocity = 0
    settled = undefined
  }

  function animate(next: number, onSettled?: () => void) {
    // 高频拖动只更新目的地，避免每次移动都取消下一帧。反向时消除旧惯性。
    target = next
    settled = onSettled
    if ((target - position.value) * velocity < 0) velocity = 0
    if (frame) return
    const run = generation

    function finish() {
      const done = settled
      stop()
      position.value = target
      onPosition?.(target)
      done?.()
    }

    if (position.value === next || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !window.requestAnimationFrame) {
      finish()
      return
    }
    let previous = performance.now()
    function tick(now: number) {
      if (run !== generation) return
      const step = springStep(position.value, velocity, target, now - previous)
      if (!step.moving) return finish()
      previous = now
      velocity = step.velocity
      position.value = step.position
      frame = requestAnimationFrame(tick)
      onPosition?.(step.position)
    }
    frame = requestAnimationFrame(tick)
  }

  onBeforeUnmount(stop)
  return { position, animate, stop }
}
