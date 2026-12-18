// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createChatReplySound } from '@/utils/chatReplySound'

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
