import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { expect, it, vi } from 'vitest'
import type { DesktopUpdateStatus } from '@gugu/desktop-contracts'
import { messages } from '@/i18n/messages'
import DesktopUpdatePane from '@desktop/account/DesktopUpdatePane.vue'

it('更新提示跟随主进程状态，测试包只允许重新下载，正式包保留重启确认入口', async () => {
  const labels = messages['zh-CN'].pageUi
  const current = { currentVersion: '2.0.0-beta.1', version: '2.0.0-beta.2' }
  const completed = { ...current, state: 'downloaded', downloadOnly: true }
  let push!: (s: DesktopUpdateStatus) => void
  const unsubscribe = vi.fn()
  const command = vi.fn(async (action: string) => ({ ok: true, result: action === 'status'
    ? { ...current, state: 'available', downloadOnly: true } : completed }))
  vi.stubGlobal('guguDesktopUpdate', { command, onStatusChanged(listener: typeof push) { push = listener; return unsubscribe } })
  const host = document.createElement('div')
  const app = createApp(DesktopUpdatePane)
  app.use(createI18n({ legacy: false, locale: 'zh-CN', messages }))
  try {
    app.mount(host)
    await vi.waitFor(() => expect(host.textContent).toContain(labels.downloadUpdate))
    expect(host.textContent).toContain(current.version)
    host.querySelector('button')!.click()
    await vi.waitFor(() => expect(host.textContent).toContain(labels.testUpdateVerified))
    expect(host.textContent).not.toContain(labels.installRestart)
    host.querySelector('button')!.click()
    expect(command.mock.calls).toEqual([['status'], ['download'], ['download']])
    await nextTick()
    push({ ...current, state: 'downloaded' })
    await nextTick()
    expect(host.textContent).toContain(labels.installRestart)
  } finally {
    app.unmount()
    vi.unstubAllGlobals()
  }
  expect(unsubscribe).toHaveBeenCalledOnce()
})
