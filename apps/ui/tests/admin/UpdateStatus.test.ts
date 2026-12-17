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
    .mockResolvedValueOnce(Response.json({ mode: 'standalone', reason_code: 'manual_image_update' }))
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

const confirm = vi.hoisted(() => vi.fn())
vi.mock('@/composables/core/useConfirmDialog', () => ({ confirmDialog: confirm }))

it('差分更新取消不提交，确认后只提交批准的摘要并显示进行中', async () => {
  const id = 'a'.repeat(64)
  authFetch.mockReset().mockResolvedValueOnce(Response.json({
    mode: 'standalone', capability: 'delta', task: { id, bytes: 1024, size: 1048576, phase: 'ready' },
  })).mockResolvedValueOnce(new Response(null, { status: 202 }))
  confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  const host = document.createElement('div')
  const app = createApp(Updates)
  app.use(createI18n({ legacy: false, locale: 'zh-CN', messages }))
  app.mount(host)
  try {
    const labels = messages['zh-CN'].adminUpdateUi
    await vi.waitFor(() => expect(host.textContent).toContain(labels.apply))
    const apply = Array.from(host.querySelectorAll('button')).find(b => b.textContent === labels.apply)!
    apply.click()
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(apply.disabled).toBe(false))
    expect(authFetch).toHaveBeenCalledTimes(1)
    apply.click()
    await vi.waitFor(() => expect(host.textContent).toContain(labels.phase.running))
    expect(authFetch).toHaveBeenLastCalledWith('/api/v1/admin/update/start',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ id }) }))
  } finally { app.unmount() }
})
