// @vitest-environment jsdom
import { webChatSessionAccess } from '@web/chat/sessionAccess'
import { workspacesApi } from '@/services/api'
import { PERSONAL_WORKSPACE_ID } from '@gugu/core/agent/commands/menu'
import { expect, it, vi } from 'vitest'
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import GuguChatWorkspace from '@/components/common/gugu-chat/sessions/GuguChatWorkspace.vue'

it('会话顶栏通过同一个选择器切换已登记目录和个人文件', async () => {
  const list = vi.fn().mockResolvedValue([{ id: 7, name: '合成工作区' }])
  const select = vi.fn().mockResolvedValue(undefined)
  const onChange = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(GuguChatWorkspace, { sessionId: 42, name: '个人文件', access: { list, select }, onChange })
  app.use(createI18n({ legacy: false, locale: 'zh', messages: {
    zh: { filesUi: { personalFiles: '个人文件' }, projectWorkspaceUi: { select: '选择工作区' } },
  } }))
  app.mount(host)
  try {
    const trigger = host.querySelector('button')!
    async function choose(label: string) {
      trigger.click()
      await vi.waitFor(() => {
        expect([...document.querySelectorAll<HTMLButtonElement>('button')]
          .some(button => button.textContent?.trim() === label && !button.disabled && button !== trigger && !button.closest('.menu-pop-leave-active'))).toBe(true)
      })
      const option = [...document.querySelectorAll<HTMLButtonElement>('button')]
        .find(button => button.textContent?.trim() === label && !button.disabled && button !== trigger && !button.closest('.menu-pop-leave-active'))!
      option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      option.click()
      await Promise.resolve()
      await nextTick()
    }
    await choose('合成工作区')
    expect(select).toHaveBeenLastCalledWith(42, 7)
    expect(onChange).toHaveBeenLastCalledWith(42, '合成工作区')
    await choose('个人文件')
    expect(select).toHaveBeenLastCalledWith(42, 'personal')
    expect(onChange).toHaveBeenLastCalledWith(42, null)
  } finally {
    app.unmount()
    host.remove()
  }
})

it('Web Host 顶栏列出全部工作区，切回个人文件时解除当前会话绑定', async () => {
  const access = webChatSessionAccess.workspace!
  vi.spyOn(workspacesApi, 'status').mockResolvedValue({
    items: [{ id: 7, name: '目录', kind: 'directory' }, { id: 8, name: '项目', kind: 'project' }],
  } as Awaited<ReturnType<typeof workspacesApi.status>>)
  const bind = vi.spyOn(workspacesApi, 'bind').mockResolvedValue(undefined)
  const unbind = vi.spyOn(workspacesApi, 'unbind').mockResolvedValue(undefined)
  try {
    expect((await access.list(42)).map(row => row.id)).toEqual([7, 8])
    await access.select(42, 7)
    expect(bind).toHaveBeenCalledWith(7, 42)
    await access.select(42, PERSONAL_WORKSPACE_ID)
    expect(unbind).toHaveBeenCalledWith(42)
  } finally {
    vi.restoreAllMocks()
  }
})
