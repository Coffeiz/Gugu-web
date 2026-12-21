// @vitest-environment jsdom
import { createApp, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { afterEach, expect, it, vi } from 'vitest'
import ProfileNotificationsPane from '@/components/common/profile/ProfileNotificationsPane.vue'
import { createBackgroundNotices, createChatReplySound } from '@/utils/chatReplySound'

const update = vi.fn()
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: {}, updateProfilePreference: update }) }))

class Notice {
  static permission: NotificationPermission = 'default'
  static requestPermission = vi.fn(async () => Notice.permission)
  static all: Notice[] = []
  close = vi.fn()
  onclick?: () => void
  constructor(readonly title: string, readonly options: NotificationOptions) { Notice.all.push(this) }
}

function mount(props = {}) {
  vi.stubGlobal('Notification', Notice)
  vi.stubGlobal('isSecureContext', true)
  const app = createApp(ProfileNotificationsPane, props)
  app.use(createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': {
    preferences: { notifications: '通知', deadlineNotice: '截止提醒', deadlineNoticeHint: '提醒', unavailable: '暂未开放' },
    subscriptionUi: { preferenceLabel: '邮件订阅', hint: '订阅' },
  } } }))
  const root = document.createElement('div')
  app.mount(root)
  return { app, buttons: root.querySelectorAll('button') }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  Notice.permission = 'default'
  Notice.all = []
  Notice.requestPermission.mockClear()
})

it('主动打开才申请权限，拒绝后保持关闭，邮件订阅仍独立更新', async () => {
  const { app, buttons } = mount()
  try {
    expect(Notice.requestPermission).not.toHaveBeenCalled()
    Notice.permission = 'denied'
    buttons[1]!.click()
    await vi.waitFor(() => expect(buttons[1]!.disabled).toBe(true))
    expect(Notice.requestPermission).toHaveBeenCalledOnce()
    expect(buttons[1]!.getAttribute('aria-pressed')).toBe('false')
    buttons[2]!.click()
    expect(update).toHaveBeenCalledWith({ emailSubscribed: true }, 'emailSubscribed')
  } finally { app.unmount() }
})

it('后台静音可通知，通知不含消息内容，重复完成不再弹出，账号切换后旧点击失效', async () => {
  Notice.permission = 'granted'
  const { app, buttons } = mount()
  const play = vi.fn()
  const notify = createChatReplySound(play)
  const reply = { id: 8, locale: 'zh-CN', open: vi.fn() }
  vi.spyOn(window, 'focus').mockImplementation(() => {})
  vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  try {
    buttons[0]!.click()
    await nextTick()
    notify('a', true, null, false, reply)
    notify('a', true, null, false, reply)
    expect(play).not.toHaveBeenCalled()
    expect(Notice.all).toHaveLength(1)
    expect(Notice.all[0]!.options).toMatchObject({ silent: true })
    expect(Notice.all[0]!.options.body).toBeUndefined()
    Notice.all[0]!.onclick!()
    expect(reply.open).toHaveBeenCalledOnce()
    notify('b', false, null, false, reply)
    notify.clear()
    Notice.all[1]!.onclick!()
    expect(reply.open).toHaveBeenCalledOnce()
    buttons[0]!.click()
    buttons[1]!.click()
    notify('c', false, null, false, reply)
    expect(play).toHaveBeenCalledOnce()
    expect(Notice.all).toHaveLength(2)
  } finally { app.unmount() }
})

it('工作台只显示站内通知开关，前台不弹系统横幅', () => {
  Notice.permission = 'granted'
  const { app, buttons } = mount({ inboxOnly: true })
  const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const show = createBackgroundNotices('inbox')
  try {
    expect(buttons).toHaveLength(2)
    show(1, '通知', vi.fn())
    expect(Notice.all).toHaveLength(0)
    focused.mockReturnValue(false)
    show(2, '通知', vi.fn())
    expect(Notice.all).toHaveLength(1)
    buttons[1]!.click()
    show(3, '通知', vi.fn())
    expect(Notice.all).toHaveLength(1)
  } finally { app.unmount() }
})

it('旧版站内静音优先，重新开启后两种消息共用提示音', async () => {
  localStorage.setItem('gugu:chat-reply:inboxSound', 'off')
  const { app, buttons } = mount()
  try {
    expect(buttons).toHaveLength(3)
    expect(buttons[1]!.getAttribute('aria-label')).toBe('浏览器通知')
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('false')
    buttons[0]!.click()
    await nextTick()
    expect(buttons[0]!.getAttribute('aria-pressed')).toBe('true')
  } finally { app.unmount() }
  const desktop = mount({ desktop: true })
  try {
    expect(desktop.buttons[1]!.getAttribute('aria-label')).toBe('系统通知')
    expect(desktop.buttons[0]!.getAttribute('aria-pressed')).toBe('true')
  } finally { desktop.app.unmount() }
})
