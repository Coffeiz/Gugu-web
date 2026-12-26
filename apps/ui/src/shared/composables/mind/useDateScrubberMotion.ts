import { rubberBandPosition } from '@/views/Mind/utils/dateScrubberMath'
import { nearestTick, tickPreview } from '@/utils/scrubberMotion'
import { useScrubberSnap } from '@/composables/useScrubberSnap'
import { computed, onBeforeUnmount, ref } from 'vue'

type MotionPhase = 'idle' | 'dragging' | 'settling' | 'handoff'

interface DateScrubberMotionOptions {
  getCount: () => number
  onPosition: (position: number) => void
  onSettled: (index: number) => void
}

/**
 * 日期滑条的手势/弹簧状态机。
 *
 * `visualPosition` 是拖动和弹簧期间唯一的视觉真相；外部内容列的位置只在 idle 时接管。
 * 弹簧结束后进入 handoff，等待内容列实际追到目标位置再归还控制权，避免旧的 centerFrac
 * 滞后一帧把已吸附的滑条拉回去。
 */
export function useDateScrubberMotion(options: DateScrubberMotionOptions) {
  const { position: visualPosition, animate, stop } = useScrubberSnap(0, options.onPosition)
  const phase = ref<MotionPhase>('idle')
  const dragging = computed(() => phase.value === 'dragging')
  const animating = computed(() => phase.value === 'settling')

  let pointerStartX = 0
  let positionAtStart = 0
  let pitchAtStart = 1
  let moved = false
  let dragTarget = 0
  let handoffTarget: number | null = null
  let handoffTimer: ReturnType<typeof setTimeout> | null = null

  function stopMotion() {
    stop()
    if (handoffTimer) clearTimeout(handoffTimer)
    handoffTimer = null
    handoffTarget = null
    phase.value = 'idle'
  }

  function begin(pointerX: number, pitch: number) {
    stopMotion()
    pointerStartX = pointerX
    positionAtStart = visualPosition.value
    dragTarget = visualPosition.value
    pitchAtStart = Math.max(1, pitch)
    moved = false
    phase.value = 'dragging'
  }

  function move(pointerX: number, ratio: number) {
    if (!dragging.value) return
    const delta = pointerX - pointerStartX
    if (Math.abs(delta) > 3) moved = true
    const count = options.getCount()
    if (!count) return
    const raw = positionAtStart - delta * ratio / pitchAtStart
    dragTarget = nearestTick(raw, count)
    // 越界位移只用于滑条和内容列回弹，松手始终提交有效日期。
    animate(raw < 0 || raw > count - 1 ? rubberBandPosition(raw, count) : tickPreview(raw, count))
  }

  function end(clickedIndex: number | null) {
    if (!dragging.value) return
    settleTo(!moved && clickedIndex !== null ? clickedIndex : dragTarget)
  }

  function settleTo(index: number) {
    const count = options.getCount()
    if (!count) return stopMotion()
    const target = nearestTick(index, count)
    if (handoffTimer) clearTimeout(handoffTimer)
    phase.value = 'settling'
    animate(target, () => {
      handoffTarget = target
      phase.value = 'handoff'
      // 内容列有自己的阻尼，等待实际滚动追上滑条后再交还控制权。
      handoffTimer = setTimeout(() => {
        handoffTimer = null
        handoffTarget = null
        phase.value = 'idle'
      }, 700)
      options.onSettled(target)
    })
  }

  function syncExternal(position: number) {
    if (phase.value === 'idle') {
      visualPosition.value = position
      return
    }
    if (phase.value === 'handoff' && handoffTarget !== null && Math.abs(position - handoffTarget) < 0.04) {
      if (handoffTimer) clearTimeout(handoffTimer)
      handoffTimer = null
      handoffTarget = null
      phase.value = 'idle'
      visualPosition.value = position
    }
  }

  onBeforeUnmount(stopMotion)
  return { visualPosition, dragging, animating, begin, move, end, stopMotion, syncExternal, settleTo }
}
