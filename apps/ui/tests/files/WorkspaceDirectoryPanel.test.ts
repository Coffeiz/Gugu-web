// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { workspaceDirectoriesApi, workspacesApi } from '@/services/api'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
vi.mock('@/composables/core/useConfirmDialog', () => ({ confirmDialog: vi.fn() }))
import Panel from '@/views/Files/components/WorkspaceDirectoryPanel.vue'

it.each(['grid', 'list'] as const)('%s 重新启用使用工作区 ID，且不打开目录', async mode => {
  vi.spyOn(workspaceDirectoriesApi, 'list').mockResolvedValue([
    { id: 7, name: '测试目录', fileCount: 0, folderCount: 0 },
  ] as Awaited<ReturnType<typeof workspaceDirectoriesApi.list>>)
  vi.spyOn(workspacesApi, 'status').mockResolvedValue({ items: [
    { id: 81, directoryId: 7, kind: 'directory', enabled: false },
    { id: 82, directoryId: 7, kind: 'project', enabled: false },
  ] } as Awaited<ReturnType<typeof workspacesApi.status>>)
  const update = vi.spyOn(workspacesApi, 'update').mockResolvedValue({} as Awaited<ReturnType<typeof workspacesApi.update>>)
  const onOpen = vi.fn()
  const host = document.createElement('div')
  const app = createApp(Panel, { mode, onOpen })
  app.use(createI18n({ legacy: false, locale: 'zh', messages: {
    zh: { workspaceUi: { disable: '停用工作区', enable: '重新启用', disabled: '已停用' } },
  }, missingWarn: false, fallbackWarn: false }))
  try {
    app.mount(host)
    const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="重新启用 · 测试目录"]')
    await vi.waitFor(() => expect(button()).toBeTruthy())
    expect(host.textContent).toContain('已停用')
    expect(host.textContent).not.toContain('重新启用')
    const toolbar = button()!.parentElement!
    expect(toolbar.querySelectorAll('button')).toHaveLength(3)
    button()!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    button()!.click()
    await vi.waitFor(() => expect(button()).toBeNull())
    expect(update).toHaveBeenCalledExactlyOnceWith(81, { enabled: true })
    const disable = host.querySelector<HTMLButtonElement>('button[aria-label="停用工作区 · 测试目录"]')!
    expect(disable.parentElement).toBe(toolbar)
    expect(host.textContent).not.toContain('已停用')
    vi.mocked(confirmDialog).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    disable.click()
    await nextTick()
    await vi.waitFor(() => expect(disable.disabled).toBe(false))
    expect(update).toHaveBeenCalledTimes(1)
    disable.click()
    await vi.waitFor(() => expect(button()).toBeTruthy())
    expect(update).toHaveBeenLastCalledWith(81, { enabled: false })
    expect(onOpen).not.toHaveBeenCalled()
    host.querySelector<HTMLElement>('[role="button"]')!.click()
    expect(onOpen).toHaveBeenCalledTimes(1)
  } finally {
    app.unmount()
    vi.restoreAllMocks()
  }
})
