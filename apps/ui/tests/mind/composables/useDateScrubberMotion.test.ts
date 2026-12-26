import { createApp } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDateScrubberMotion } from '@/composables/mind/useDateScrubberMotion'

describe('useDateScrubberMotion', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function setup() {
    const settled = vi.fn()
    const positions: number[] = []
    let motion!: ReturnType<typeof useDateScrubberMotion>
    const app = createApp({
      setup() {
        motion = useDateScrubberMotion({
          getCount: () => 8,
          onPosition: value => positions.push(value),
          onSettled: settled,
        })
        return () => null
      },
    })
    app.mount(document.createElement('div'))
    return { motion, positions, settled, app }
  }

  it.each([-1, 1])('轻拖时允许小幅偏移，松手回到原刻度，方向 %i', direction => {
    vi.useFakeTimers()
    const { motion, settled, app } = setup()
    motion.syncExternal(3)
    motion.begin(100, 20)
    motion.move(100 - 8 * direction, 1)
    vi.advanceTimersByTime(800)
    const offset = (motion.visualPosition.value - 3) * direction
    expect(offset).toBeGreaterThan(0)
    expect(offset).toBeLessThanOrEqual(0.1)
    motion.end(null)
    vi.advanceTimersByTime(800)
    expect(motion.visualPosition.value).toBe(3)
    expect(settled).toHaveBeenCalledExactlyOnceWith(3)
    app.unmount()
  })

  it.each([[0, 1], [7, -1]])('拖过边界 %i 后弹回，内容区同步收到连续位移', (edge, direction) => {
    vi.useFakeTimers()
    const { motion, positions, settled, app } = setup()
    motion.syncExternal(edge)
    motion.begin(0, 20)
    motion.move(100 * direction, 1)
    vi.advanceTimersByTime(800)
    const pull = (edge - positions.at(-1)!) * direction
    expect(pull).toBeGreaterThan(0)
    expect(pull).toBeLessThan(1)
    motion.end(null)
    vi.advanceTimersByTime(64)
    const returning = (edge - positions.at(-1)!) * direction
    expect(returning).toBeGreaterThan(0)
    expect(returning).toBeLessThan(pull)
    vi.advanceTimersByTime(800)
    expect(positions.at(-1)).toBe(edge)
    expect(settled).toHaveBeenCalledExactlyOnceWith(edge)
    app.unmount()
  })

  it('跨中点才吸附，快速反向后按最后指针位置落档，松手不重启弹簧', () => {
    vi.useFakeTimers()
    const { motion, positions, settled, app } = setup()
    motion.syncExternal(3)
    motion.begin(100, 20)
    motion.move(91, 1)
    vi.advanceTimersByTime(32)
    expect(motion.visualPosition.value).toBeGreaterThan(3)
    expect(motion.visualPosition.value).toBeLessThan(3.5)
    motion.move(89, 1)
    vi.advanceTimersByTime(32)
    expect(motion.visualPosition.value).toBeGreaterThan(3)
    motion.move(131, 1)
    vi.advanceTimersByTime(16)
    const before = motion.visualPosition.value
    motion.end(3)
    vi.advanceTimersByTime(16)
    expect(before - motion.visualPosition.value).toBeGreaterThan(positions.at(-3)! - before)
    vi.advanceTimersByTime(1000)
    expect(settled).toHaveBeenCalledExactlyOnceWith(1)
    expect(positions.at(-1)).toBe(1)
    app.unmount()
  })

  it('减少动态效果时立即定位，夹紧首尾并忽略内容列迟到的旧位置', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { motion, settled, app } = setup()
    motion.begin(0, 10)
    motion.move(-200, 1)
    expect(motion.visualPosition.value).toBeGreaterThan(7)
    expect(settled).not.toHaveBeenCalled()
    motion.end(null)
    motion.syncExternal(2)
    expect(motion.visualPosition.value).toBe(7)
    motion.syncExternal(7)
    motion.syncExternal(4)
    expect(motion.visualPosition.value).toBe(4)
    motion.begin(0, 10)
    motion.move(200, 1)
    motion.end(null)
    expect(settled.mock.calls).toEqual([[7], [0]])
    app.unmount()
  })

  it('时间轴开始新拖拽时可中止松手后的滑杆弹簧，不再持续发出旧位置', () => {
    const frames = new Map<number, FrameRequestCallback>()
    let nextFrameId = 0
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      const id = ++nextFrameId
      frames.set(id, callback)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))

    const { motion, positions, app } = setup()
    motion.settleTo(4)
    const [firstId, firstFrame] = frames.entries().next().value!
    frames.delete(firstId)
    firstFrame(16)
    expect(positions.at(-1)).toBeGreaterThan(0)

    const staleFrame = frames.values().next().value!
    const emittedBeforeInterrupt = positions.length
    motion.stopMotion()

    expect(frames.size).toBe(0)
    expect(motion.animating.value).toBe(false)
    // 即使已取出的旧回调恰好又被浏览器调度，也不能再写时间轴位置。
    staleFrame(32)
    expect(positions).toHaveLength(emittedBeforeInterrupt)

    app.unmount()
  })
})
