// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createBackgroundNotices, createChatReplySound, refreshNotificationPermission, requestNotificationPermission, setReplyEnabled } from '@/utils/chatReplySound'

it('聊天内聚焦静音，切出、收起和后台会话各提醒一次，重复事件不补响', () => {
  const play = vi.fn()
  const notify = createChatReplySound(play)
  const panel = document.createElement('div')
  const input = panel.appendChild(document.createElement('input'))
  document.body.append(panel)
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  try {
    input.focus()
    notify('read', true, panel)
    input.blur()
    notify('read', true, panel)
    notify('detached', true, panel, true)
    expect(play).not.toHaveBeenCalled()
    notify('outside', true, panel)
    notify('outside', true, panel)
    notify('closed', false, null)
    input.focus()
    notify('other-session', false, panel)
    expect(play).toHaveBeenCalledTimes(3)
    focus.mockReturnValue(false)
    notify('background', true, panel, true)
    expect(play).toHaveBeenCalledTimes(4)
  } finally {
    panel.remove()
    focus.mockRestore()
  }
})

it('桌面端站内通知经主进程投递，权限状态从原生宿主刷新，拒绝时不投递', async () => {
  let state: 'default' | 'granted' | 'denied' = 'default'
  const notifyInbox = vi.fn()
  const permission = vi.fn(async (action?: 'status' | 'request') => {
    if (action === 'request' && state === 'default') state = 'granted'
    return state
  })
  ;(window as Window & { guguChatFabHost?: unknown }).guguChatFabHost = { notifyInbox, notificationPermission: permission }
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  try {
    expect(await refreshNotificationPermission()).toBe('default')
    const show = createBackgroundNotices('inbox')
    show(1, '站内通知', vi.fn())
    await vi.waitFor(() => expect(permission).toHaveBeenCalledWith('status'))
    expect(notifyInbox).not.toHaveBeenCalled()
    expect(await requestNotificationPermission()).toBe('granted')
    show(2, '站内通知', vi.fn())
    await vi.waitFor(() => expect(notifyInbox).toHaveBeenCalledWith(expect.any(String)))
    setReplyEnabled('inboxSystem', false)
    show(3, '站内通知', vi.fn())
    await Promise.resolve()
    expect(notifyInbox).toHaveBeenCalledOnce()
  } finally {
    focus.mockRestore()
    setReplyEnabled('inboxSystem', true)
    delete (window as Window & { guguChatFabHost?: unknown }).guguChatFabHost
  }
})
