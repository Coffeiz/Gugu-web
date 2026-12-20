import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import type DocumentFindBar from '../../viewers/DocumentFindBar.vue'
import { findDocumentMatches, findRenderedDocumentMatches, renderedDocumentText } from '../../viewers/documentFind'
import type { ChatMessage } from '../chatTypes'
import { renderChatMd } from './markdown'

export function useChatFind(viewport: Ref<HTMLElement | null>, session: () => number | null,
  rows: () => readonly { msg: ChatMessage }[], jump: (index: number) => void) {
  const findBar = ref<InstanceType<typeof DocumentFindBar>>()
  const findOpen = ref(false)
  const findQuery = ref('')
  const findCurrent = ref(0)
  let previousFocus: HTMLElement | null = null
  let pending = false
  let observer: MutationObserver | undefined
  let marks: Highlight | undefined
  let active: Highlight | undefined

  // 虚拟列表只挂载部分消息。用惰性模板提取正文，避免触发图片请求或把链接地址算进命中。
  const cache = new WeakMap<ChatMessage, { source: string; text: string }>()
  const matches = computed(() => {
    const query = findQuery.value
    if (!findOpen.value || !query) return []
    const template = document.createElement('template')
    return rows().flatMap(({ msg }, row) => {
      if (!['ai', 'user', 'member'].includes(msg.role) || !msg.text) return []
      const source = msg.html ?? msg.text
      let entry = cache.get(msg)
      if (!entry || entry.source !== source) {
        template.innerHTML = msg.html ?? renderChatMd(msg.text, msg.references)
        entry = { source, text: renderedDocumentText(template.content).text }
        cache.set(msg, entry)
      }
      return findDocumentMatches(entry.text, query).map((_, occurrence) => ({ row, occurrence, id: msg.id }))
    })
  })
  const findTotal = computed(() => matches.value.length)
  function clear() {
    const registry = globalThis.CSS?.highlights
    if (marks && registry?.get('chat-find-match') === marks) registry.delete('chat-find-match')
    if (active && registry?.get('chat-find-current') === active) registry.delete('chat-find-current')
    marks = active = undefined
  }
  function paint() {
    clear()
    const root = viewport.value
    const hit = matches.value[findCurrent.value - 1]
    if (!root || !hit) return
    const registry = globalThis.CSS?.highlights
    if (registry && typeof Highlight !== 'undefined') marks = new Highlight()
    for (const row of root.querySelectorAll<HTMLElement>('.msg-virtual-row[data-index]')) {
      const body = row.querySelector<HTMLElement>('.msg-bubble')
      if (!body) continue
      const ranges = findRenderedDocumentMatches(body, findQuery.value)
      for (const range of ranges) marks?.add(range)
      const range = ranges[hit.occurrence]
      if (Number(row.dataset.index) !== hit.row || !range) continue
      if (marks) {
        active = new Highlight(range)
        active.priority = 1
      }
      if (pending && range.getBoundingClientRect) {
        pending = false
        const rect = range.getBoundingClientRect()
        const bounds = root.getBoundingClientRect()
        const top = findBar.value?.panelBounds()?.bottom ?? bounds.top
        if (rect.top < top || rect.bottom > bounds.bottom)
          root.scrollTop += rect.top - (top + bounds.bottom) / 2
      }
    }
    if (marks) registry.set('chat-find-match', marks)
    if (active) registry.set('chat-find-current', active)
  }
  function reveal() {
    const hit = matches.value[findCurrent.value - 1]
    pending = !!hit
    if (hit && !viewport.value?.querySelector(`.msg-virtual-row[data-index="${hit.row}"]`)) jump(hit.row)
    void nextTick(paint)
  }
  function stepFind(direction: 1 | -1) {
    if (!findTotal.value) return
    findCurrent.value = (findCurrent.value - 1 + direction + findTotal.value) % findTotal.value + 1
    reveal()
  }
  watch([matches, findQuery], ([hits, query], [old, previous]) => {
    const last = old[findCurrent.value - 1]
    const index = query === previous && last
      ? hits.findIndex(hit => hit.id === last.id && hit.occurrence === last.occurrence) : -1
    findCurrent.value = hits.length ? Math.max(0, index) + 1 : 0
    if (index < 0) reveal()
    else paint()
  }, { flush: 'post' })
  function close() {
    observer?.disconnect()
    findOpen.value = false
    findQuery.value = ''
    clear()
  }
  function closeFind() {
    close()
    previousFocus?.focus({ preventScroll: true })
    previousFocus = null
  }
  function shortcut(event: KeyboardEvent) {
    const root = viewport.value?.closest<HTMLElement>('.chat-window') ?? viewport.value?.parentElement
    if (!root || event.isComposing || event.defaultPrevented) return
    const inside = event.target instanceof Node && root.contains(event.target)
    if (!inside && !(event.target === document.body && root.matches(':hover, .chat-window--standalone'))) return
    if (event.key === 'Escape' && findOpen.value) {
      event.preventDefault()
      event.stopImmediatePropagation()
      closeFind()
      return
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (!findOpen.value) {
      previousFocus = document.activeElement as HTMLElement | null
      findOpen.value = true
      observer = new MutationObserver(paint)
      observer.observe(viewport.value!, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-index'] })
    }
    void nextTick(() => findBar.value?.focusInput())
  }
  watch(session, close)
  onMounted(() => window.addEventListener('keydown', shortcut, true))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', shortcut, true)
    close()
  })
  return { findBar, findOpen, findQuery, findCurrent, findTotal, stepFind, closeFind }
}
