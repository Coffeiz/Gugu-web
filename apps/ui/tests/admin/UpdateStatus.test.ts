import { expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import { messages } from '@/i18n/messages'
import Updates from '@web/views/Admin/Updates/index.vue'

const authFetch = vi.hoisted(() => vi.fn())
vi.mock('@/stores/admin', () => ({ useAdminStore: () => ({ authFetch }) }))

it.each(['zh-CN', 'en-US', 'ja-JP'] as const)('%s 版本更新页仅查询部署状态，刷新失败保留原状态', async locale => {
  const labels = messages[locale].adminUpdateUi
  authFetch.mockReset()
    .mockResolvedValueOnce(Response.json({ mode: 'integrated_compose', reason_code: 'manual_image_update' }))
    .mockRejectedValueOnce(new Error('synthetic-internal-detail'))
    .mockResolvedValueOnce(Response.json({ mode: 'unknown', reason_code: 'deployment_unrecognized' }))
  const host = document.createElement('div')
  const app = createApp(Updates)
  app.use(createI18n({ legacy: false, locale, messages }))
  app.mount(host)
  try {
    await vi.waitFor(() => expect(host.textContent).toContain(labels.reasons.manual_image_update))
    const buttons = host.querySelectorAll('button')
    expect(buttons).toHaveLength(1)
    const refresh = buttons[0]!
    expect(refresh.title).toBe(labels.refresh)
    refresh.click()
    await vi.waitFor(() => expect(host.textContent).toContain(labels.updateUnavailable))
    expect(host.textContent).not.toContain('synthetic-internal-detail')
    expect(host.textContent).toContain(labels.reasons.manual_image_update)
    refresh.click()
    await vi.waitFor(() => expect(host.textContent).toContain(labels.reasons.deployment_unrecognized))
    expect(host.textContent).not.toContain(labels.updateUnavailable)
    expect(authFetch.mock.calls).toEqual(Array(3).fill(['/api/v1/admin/update/status']))
  } finally {
    app.unmount()
  }
})
