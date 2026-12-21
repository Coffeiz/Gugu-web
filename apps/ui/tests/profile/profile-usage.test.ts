import { createPinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'
import { useProfileUsageStore } from '@/stores/profileUsage'
import { beginAccountBoundary } from '@/utils/accountBoundary'

const report = (count: number) => ({
  labels: ['2026-12-07'], tokens_in: [count], cache_read: [0], cache_write: [0], tokens_out: [0],
})

afterEach(() => {
  vi.restoreAllMocks()
})

it('重新打开时复用新鲜用量，过期后合并后台请求并保留旧数据', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
  const store = useProfileUsageStore(createPinia())
  const load = vi.fn().mockResolvedValueOnce(report(12))
  await store.refresh(load)
  clock.mockReturnValue(29_000)
  await store.refresh(load)
  expect(load).toHaveBeenCalledTimes(1)

  clock.mockReturnValue(30_000)
  const response = Promise.withResolvers<ReturnType<typeof report>>()
  load.mockReturnValueOnce(response.promise)
  const refresh = store.refresh(load)
  await store.refresh(load)
  expect(load).toHaveBeenCalledTimes(2)
  expect(store.trends).toEqual(report(12))
  response.resolve(report(28))
  await refresh
  expect(store.trends).toEqual(report(28))
})

it('刷新失败保留上次结果，切换账号清空缓存并丢弃旧请求', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
  const store = useProfileUsageStore(createPinia())
  await store.refresh(async () => report(12))
  clock.mockReturnValue(31_000)
  await expect(store.refresh(async () => { throw new Error('读取失败') })).rejects.toThrow('读取失败')
  expect(store.trends).toEqual(report(12))

  const old = Promise.withResolvers<ReturnType<typeof report>>()
  const previous = store.refresh(() => old.promise)
  beginAccountBoundary()
  expect(store.trends).toBeNull()
  await store.refresh(async () => report(5))
  old.resolve(report(19))
  await previous
  expect(store.trends).toEqual(report(5))
})
