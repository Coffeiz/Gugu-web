/**
 * 窗口状态、样式与小窗高度跟随的唯一所有权：open / expanded / resizing、窗口坐标、
 * z-index、通知锚点、播放器样式和内容自适应高度。
 *
 * 不拥有：消息/会话/流式（useChatConversation）、附件/录音（useChatAttachments）、
 * 音频播放（useChatAudio）、IM 连接（useChatImConnect）、FAB 行为。
 *
 * 依赖：useChatWindow 需要 windowRef（chat-window DOM 引用，由 GuguChatWindow.vue
 * 通过 defineExpose 暴露）、
 * messagesEl（消息容器 ref，由 useChatConversation 通过 messageListRef.el 提供）。
 */
import { ref, computed, watch, onMounted, onUnmounted, type ComputedRef, type Ref } from 'vue'
import { animateChatBounds } from './animateChatBounds'
import { audioTrackKey, useAudioStore } from '@/stores/audio'
import { useUiStore } from '@/stores/ui'
import { nextZ, raisePopoversAbove } from '@/composables/core/windowz'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'
import { createChatReplySound } from '@/utils/chatReplySound'
import { playGuguSfx } from '@/services/sfx'
import { SMALL_W, SMALL_H, SIDEBAR_W, SESSION_KEY, LAST_SESSION_KEY, MINI_PINNED_KEY, REOPEN_RESUME_KEY, LAST_WINDOW_MODE_KEY } from '../chatConstants'

const MP_EST_H = 112   // 播放器外高估值（含 padding，用于通知锚点堆叠避让）

export interface UseChatWindowOptions {
  windowRef: Ref<HTMLElement | null>
  messagesEl: ComputedRef<HTMLElement | null>
  nativeResize?: boolean
}

export function useChatWindow(options: UseChatWindowOptions) {
  const audioStore = useAudioStore()
  const uiStore = useUiStore()

  // ── 状态 ────────────────────────────────────────────
  const open       = ref(false)
  const expanded   = ref(false)
  let lastExpanded = localStorage.getItem(LAST_WINDOW_MODE_KEY) === 'expanded'
  const resizing   = ref(false)   // 只表示用户主动的大/小窗位形过渡，不代表浏览器 viewport resize
  const chatClosing = ref(false)
  const chatZ      = ref(nextZ())
  const miniPinned = ref(localStorage.getItem(MINI_PINNED_KEY) !== 'false')
  const reopenResume = ref(localStorage.getItem(REOPEN_RESUME_KEY) !== '0')

  // 每首新打开或刷新后恢复的音频都默认固定播放器，避免播放器被悬浮球遮住。
  // 用户手动取消固定后，在同一首音频生命周期内仍保持取消状态。
  watch(() => audioTrackKey(audioStore.file), (key, previousKey) => {
    if (key != null && key !== previousKey) miniPinned.value = true
  })

  // ── 大/小窗位形过渡生命周期 ────────────────────────────
  let resizeAnimation: Animation | null = null
  let previousBounds: DOMRect | null = null
  let _resizeScrollFrame: number | null = null
  let _resizeObserver: ResizeObserver | null = null
  let _resizeAnchor: { index: string; fraction: number } | null = null
  let _resizeAtBottom = false
  function restoreResizeAnchor() {
    const el = options.messagesEl.value
    if (!el) return
    if (_resizeAtBottom) {
      el.scrollTop = el.scrollHeight - el.clientHeight
      return
    }
    if (!_resizeAnchor) return
    const row = el.querySelector<HTMLElement>(`.msg-virtual-row[data-index="${_resizeAnchor.index}"]`)
    if (!row) return
    const rect = row.getBoundingClientRect()
    const viewport = el.getBoundingClientRect()
    const scaleY = (resizeAnimation || options.nativeResize) && el.offsetHeight ? viewport.height / el.offsetHeight : 1
    el.scrollTop += (rect.top + rect.height * _resizeAnchor.fraction - viewport.bottom) / (scaleY || 1)
  }
  function observeResizeAnchor() {
    _resizeScrollFrame = null
    const el = options.messagesEl.value
    if (!resizing.value || !el) return
    const shell = options.windowRef.value
    const from = previousBounds
    previousBounds = null
    const to = shell?.getBoundingClientRect()
    if (shell && from && to && !options.nativeResize) {
      resizeAnimation = animateChatBounds(shell, from, to)
    }
    _resizeObserver = new ResizeObserver(restoreResizeAnchor)
    _resizeObserver.observe(el)
    const spacer = el.querySelector('.msg-virtual-spacer')
    if (spacer) _resizeObserver.observe(spacer)
    restoreResizeAnchor()
    if (resizeAnimation) resizeAnimation.onfinish = () => finishResizing()
    else if (!options.nativeResize) finishResizing()
  }
  function finishResizing(restoreAnchor = true) {
    _resizeObserver?.disconnect()
    _resizeObserver = null
    if (_resizeScrollFrame !== null) cancelAnimationFrame(_resizeScrollFrame)
    _resizeScrollFrame = null
    if (resizing.value && restoreAnchor) restoreResizeAnchor()
    _resizeAnchor = null
    _resizeAtBottom = false
    resizing.value = false
    previousBounds = null
    resizeAnimation?.cancel()
    resizeAnimation = null
  }

  // 视口尺寸
  const vw = ref(window.innerWidth)
  const vh = ref(window.innerHeight)
  function onResize() {
    vw.value = window.innerWidth
    vh.value = window.innerHeight
    if (resizing.value && !options.nativeResize) finishResizing()
  }

  const contentH = ref(SMALL_H)
  const compactGrowth = ref(false)
  const smallH = computed(() => {
    const maxH = Math.max(0, Math.min(vh.value * 0.85, vh.value - 88 - 16))
    const limit = compactGrowth.value ? maxH : Math.min(maxH, vh.value / 2)
    return Math.min(limit, Math.max(SMALL_H, contentH.value))
  })

  function syncSmallH() {
    const el = options.messagesEl.value
    const shell = options.windowRef.value
    if (!open.value || !el || !shell || resizing.value) return
    const spacer = el.querySelector<HTMLElement>('.msg-virtual-spacer')
    if (!spacer) return
    // scrollHeight 至少等于视口高度，不能用来判断内容变短后的自然高度。
    const status = el.querySelector<HTMLElement>('.chat-generation-status')
    const chromeH = shell.offsetHeight - el.clientHeight
    contentH.value = chromeH + spacer.offsetHeight + (status?.offsetHeight ?? 0)
  }

  watch([open, options.messagesEl, options.windowRef, resizing], ([visible, el, shell, inTransition], _previous, onCleanup) => {
    if (!visible || !el || !shell || inTransition) return
    syncSmallH()
    const observer = new ResizeObserver(syncSmallH)
    const spacer = el.querySelector('.msg-virtual-spacer')
    if (spacer) observer.observe(spacer)
    observer.observe(el)
    observer.observe(shell)
    const statusObserver = new MutationObserver(syncSmallH)
    statusObserver.observe(el, { childList: true })
    onCleanup(() => {
      observer.disconnect()
      statusObserver.disconnect()
    })
  }, { flush: 'post' })

  // 先记录旧位置，下个绘制帧读取目标布局，通过变换还原旧窗口边界，再过渡到目标布局。
  function markResizing() {
    previousBounds = options.windowRef.value?.getBoundingClientRect() ?? null
    resizeAnimation?.cancel()
    resizeAnimation = null
    _resizeObserver?.disconnect()
    _resizeObserver = null
    const el = options.messagesEl.value
    _resizeAtBottom = !!el && el.scrollHeight - el.scrollTop - el.clientHeight <= 2
    _resizeAnchor = null
    if (el && !_resizeAtBottom) {
      const bottom = el.getBoundingClientRect().bottom
      const rows = Array.from(el.querySelectorAll<HTMLElement>('.msg-virtual-row[data-index]'))
      const row = rows.find(row => row.getBoundingClientRect().bottom >= bottom)
      if (row) {
        const rect = row.getBoundingClientRect()
        _resizeAnchor = { index: row.dataset.index!, fraction: Math.max(0, Math.min(1, (bottom - rect.top) / rect.height)) }
      }
    }
    resizing.value = true
    // 同时监听视口与虚拟内容高度，在布局完成后、绘制前校准锚点。
    // 不能逐帧轮询：rAF 可能先于虚拟行测量，导致上一帧的高度被拿来滚动。
    if (_resizeScrollFrame !== null) cancelAnimationFrame(_resizeScrollFrame)
    _resizeScrollFrame = requestAnimationFrame(observeResizeAnchor)

  }

  // ── 窗口层级 ────────────────────────────────────────────
  function raiseChat() {
    chatZ.value = nextZ()
    raisePopoversAbove(chatZ.value)
  }
  watch(open, v => { if (v) raiseChat() })

  // FAB 层级：离场动画尚未结束时窗口仍缩回悬浮球，不能提前把球提到窗口前面。
  // after-leave 后才恢复常驻最高层，避免关闭瞬间球盖住窗口。
  const fabZ = computed(() => (open.value || chatClosing.value) ? chatZ.value - 1 : 99999)

  // ── 位置样式 ────────────────────────────────────────────
  const windowStyle = computed(() => {
    if (expanded.value) {
      const left = Math.max(SIDEBAR_W + 12, vw.value * 0.4 - 12)
      return { top: '12px', right: '12px', bottom: '12px', left: `${left}px`, zIndex: chatZ.value }
    }
    return {
      top:    `max(var(--desktop-topbar-height, -100vh), ${vh.value - 88 - smallH.value}px)`,
      left:   `${vw.value - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--floating-edge')) - SMALL_W}px`,
      right:  'var(--floating-edge)',
      bottom: '88px',
      zIndex: chatZ.value,
    }
  })

  // 播放器联动：小窗展开时放到窗口后面；紧凑聊天窗与播放器同层，利用 DOM 顺序
  // 让聊天窗背景覆盖播放器投到聊天区域内的阴影，同时保留播放器本体的独立空隙和点击区。
  // 聊天窗关闭时播放器仍悬在 fab 上方。
  const miniPlayerStyle = computed(() => {
    const bottom = (open.value && !expanded.value) ? 88 + smallH.value + 8 : 88
    const origin = (open.value && !expanded.value)
      ? '50% 50%'
      : `calc(100% - 25px) calc(100% + ${bottom - 53}px)`
    const zIndex = expanded.value ? chatZ.value - 1 : open.value ? chatZ.value : chatZ.value + 1
    return { bottom: `${bottom}px`, transformOrigin: origin, zIndex }
  })

  // 通知锚点：始终浮在「小窗 / 音乐播放器」上方，不与之重叠。
  const notifyAnchor = computed(() => {
    const hasPlayer = !!audioStore.file && (miniPinned.value || open.value)
    if (open.value && !expanded.value) {
      const winTop = 88 + smallH.value
      return (hasPlayer ? winTop + 8 + MP_EST_H : winTop) + 12
    }
    return hasPlayer ? 88 + MP_EST_H + 12 : 90
  })
  watch(notifyAnchor, v => { uiStore.chatNotifyAnchor = v }, { immediate: true })

  // 通知开合的缩放原点（与音乐播放器同逻辑）
  const notifyOrigin = computed(() => {
    const hasPlayer = !!audioStore.file && (miniPinned.value || open.value)
    if (!open.value && !hasPlayer) {
      return `calc(100% - 25px) calc(100% + ${notifyAnchor.value - 53}px)`
    }
    return '50% 50%'
  })
  watch(notifyOrigin, v => { uiStore.chatNotifyOrigin = v }, { immediate: true })

  // 退出动画结束后再重置布局，输入编辑器随窗口一同卸载。
  function closeChat() {
    lastExpanded = expanded.value
    localStorage.setItem(LAST_WINDOW_MODE_KEY, lastExpanded ? 'expanded' : 'compact')
    finishResizing(false)
    chatClosing.value = true
    open.value = false
  }

  function finishChatClose() {
    chatClosing.value = false
    if (!open.value) {
      expanded.value = false
      compactGrowth.value = false
    }
  }

  function openInLastMode() {
    expanded.value = lastExpanded
    open.value = true
  }

  const notifyReply = createChatReplySound(() => playGuguSfx('message'))
  watch(accountBoundaryEpoch, notifyReply.clear, { flush: 'sync' })
  onUnmounted(notifyReply.clear)
  function playIncomingMessageSfx(runId: string, current: boolean, id: number, show: () => void, standalone = false) {
    notifyReply(runId, current && open.value, options.windowRef.value, standalone, {
      id, locale: document.documentElement.lang, open: show,
    })
  }

  // ── 持久化 ────────────────────────────────────────────
  watch(miniPinned, v => localStorage.setItem(MINI_PINNED_KEY, String(v)))

  // ── 视口监听 ────────────────────────────────────────────
  onMounted(() => {
    window.addEventListener('resize', onResize)
  })
  onUnmounted(() => {
    window.removeEventListener('resize', onResize)
    finishResizing(false)
  })

  return {
    // 状态
    open, expanded, resizing, chatClosing, chatZ, fabZ,
    vw, vh, contentH, smallH,
    miniPinned, reopenResume,
    // 样式
    windowStyle, miniPlayerStyle, notifyAnchor, notifyOrigin,
    // 方法
    setOpen: (v: boolean) => { open.value = v },
    setExpanded: (v: boolean) => { expanded.value = v },
    markResizing, finishNativeResize: () => { if (resizing.value && options.nativeResize) finishResizing() }, raiseChat, closeChat, finishChatClose, openInLastMode,
    playIncomingMessageSfx,
    enableCompactGrowth: () => { compactGrowth.value = true },
    // 滚动定位前先同步尺寸。
    onSyncSmallH: syncSmallH,
    // 常量
    SESSION_KEY, LAST_SESSION_KEY,
  }
}
