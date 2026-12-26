// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { useUiStore } from '@/stores/ui'

const show = vi.hoisted(() => Object.assign(vi.fn(), { clear: vi.fn() }))
vi.mock('@/utils/chatReplySound', () => ({
  createBackgroundNotices: () => show,
  replyEnabled: (setting: string) => setting === 'system',
}))
vi.mock('@/services/api', () => ({ notificationsApi: { latestBubble: async () => ({ bubble: { id: 11 } }) } }))

it('登录补弹保留站内气泡，实时重放不重复发系统通知，切换账号后重新计数', async () => {
  setActivePinia(createPinia())
  const ui = useUiStore()
  await ui.checkLoginBubble('example')
  expect(ui.liveNotification?.id).toBe(11)
  ui.pushNotification({ id: 11 })
  expect(show).not.toHaveBeenCalled()
  ui.pushNotification({ id: 12 })
  ui.pushNotification({ id: 12 })
  expect(show).toHaveBeenCalledTimes(1)
  ui.resetAccountState()
  expect(show.clear).toHaveBeenCalledOnce()
  ui.pushNotification({ id: 12 })
  expect(show).toHaveBeenCalledTimes(2)
})
