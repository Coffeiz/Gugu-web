import { reactive } from 'vue'
import { expect, it, vi } from 'vitest'
import { desktopMailAccess } from '@desktop/mail/access'

vi.mock('@desktop/bridge/bridge', () => ({
  nativeDesktopBridge: () => undefined,
  requestDesktopMail: async (command: unknown) => structuredClone(command),
}))

it('桌面聚合收件箱可跨 IPC 传递响应式分页游标', async () => {
  const cursor = reactive({ 'account-a': 21, 'account-b': 8 })
  await expect(desktopMailAccess.request({ action: 'inbox', before: cursor, unreadOnly: true, query: '合成邮件' }))
    .resolves.toEqual({ action: 'inbox', before: { 'account-a': 21, 'account-b': 8 }, unreadOnly: true, query: '合成邮件' })
})
