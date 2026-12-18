type Setting = 'sound' | 'system' | 'inboxSound' | 'inboxSystem'
const key = (kind: Setting) => 'gugu:chat-reply:' + kind
type NativeHost = { notifyReply?: (id: number, locale: string) => void }
function nativeHost() {
  return (window as Window & { guguChatFabHost?: NativeHost }).guguChatFabHost
}

export function notificationPermission() {
  if (nativeHost()?.notifyReply) return 'native'
  return window.isSecureContext && typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
}

// 声音和通知权限按设备保存。每次投递重新读取，让主窗和分离窗立即共享设置。
export function replyEnabled(kind: Setting) {
  try { return localStorage.getItem(key(kind)) !== 'off' }
  catch { return true }
}
export function setReplyEnabled(kind: Setting, enabled: boolean) {
  localStorage.setItem(key(kind), enabled ? 'on' : 'off')
}

function replyText(locale: string) {
  if (locale.startsWith('en')) return 'Gugu has a new reply'
  if (locale.startsWith('ja')) return '咕咕から新しい返信があります'
  return '咕咕有新回复'
}

type Reply = { id: number; locale: string; open: () => void }

export function createBackgroundNotices(channel: 'inbox' | 'reply') {
  const active = new Map<number, Notification>()
  function show(id: number, title: string, open: () => void) {
    if ((!document.hidden && document.hasFocus()) || !replyEnabled(channel === 'inbox' ? 'inboxSystem' : 'system')) return
    try {
      if (notificationPermission() !== 'granted') return
      active.get(id)?.close()
      const notice = new Notification(title, { tag: 'gugu:' + channel + ':' + id, silent: true })
      active.set(id, notice)
      notice.onclose = () => { if (active.get(id) === notice) active.delete(id) }
      notice.onclick = () => {
        if (active.get(id) !== notice) return
        active.delete(id)
        notice.close()
        window.focus()
        open()
      }
    } catch { /* 系统拒绝通知时不影响会话收尾。 */ }
  }
  show.clear = () => {
    for (const notice of active.values()) notice.close()
    active.clear()
  }
  return show
}

/** 同一回复可能同时通过会话流和账号事件送达，已读的回复也要去重。 */
export function createChatReplySound(play: () => void) {
  const seen = new Set<string>()
  const browser = createBackgroundNotices('reply')
  function notify(runId: string, visible: boolean, panel: HTMLElement | null, standalone = false, reply?: Reply) {
    if (runId) {
      if (seen.has(runId)) return
      seen.add(runId)
      if (seen.size > 256) seen.delete(seen.values().next().value!)
    }
    const focused = !document.hidden && document.hasFocus()
    if (focused && visible && (standalone || panel?.contains(document.activeElement))) return
    if (replyEnabled('sound')) play()
    if (focused || !reply || !replyEnabled('system')) return
    const { id, locale, open } = reply
    const host = nativeHost()
    if (host?.notifyReply) host.notifyReply(id, locale)
    else browser(id, replyText(locale), open)
  }
  notify.clear = () => {
    browser.clear()
    seen.clear()
  }
  return notify
}
