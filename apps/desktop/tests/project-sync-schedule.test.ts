import { expect, it, vi } from 'vitest'
import { createProjectSyncSchedule } from '../src/main/auth/project-sync.js'

it('合并连续项目写入，同步期间的新写入触发下一轮，空闲时定期读取云端', async () => {
  vi.useFakeTimers()
  const schedule = createProjectSyncSchedule()
  try {
    let finish: () => void = () => {}
    const sync = vi.fn<() => Promise<unknown>>()
      .mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
      .mockResolvedValue(undefined)
    schedule.register(sync)
    schedule.wake()
    expect(sync).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(sync).toHaveBeenCalledTimes(1)
    schedule.wake()
    schedule.wake()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sync).toHaveBeenCalledTimes(1)
    finish()
    await vi.advanceTimersByTimeAsync(301)
    expect(sync).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(sync).toHaveBeenCalledTimes(3)
    schedule.stop()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(sync).toHaveBeenCalledTimes(3)
  } finally {
    schedule.stop()
    vi.useRealTimers()
  }
})
