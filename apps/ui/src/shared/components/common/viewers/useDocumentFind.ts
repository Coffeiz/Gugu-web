import { nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch, type Ref } from 'vue'
import type { EditorView } from '@codemirror/view'
import { findDocumentMatches, findRenderedDocumentMatches, type DocumentMatch } from './documentFind'
import type DocumentFindBar from './DocumentFindBar.vue'

let dismissActiveFind: (() => void) | undefined

export function useDocumentFind(options: {
  available: Ref<boolean>
  root: Ref<HTMLElement | null>
  markdown: Ref<HTMLElement | null>
  viewport: Ref<HTMLElement | null>
  editor: Ref<EditorView | null>
  editorMarks?: typeof import('./documentFindEditor').updateEditorFind
  content: () => unknown
  fileKey: () => unknown
}) {
  const bar = ref<InstanceType<typeof DocumentFindBar>>()
  const open = ref(false)
  const query = ref('')
  const current = ref(0)
  const total = ref(0)
  let matches: DocumentMatch[] = []
  let ranges: Range[] = []
  let markedEditor: EditorView | null = null
  let marks: Highlight | undefined
  let activeMark: Highlight | undefined
  let fallbackSelection: Range | undefined

  function clearHighlights() {
    if (markedEditor?.dom.isConnected) options.editorMarks?.(markedEditor, undefined, [])
    markedEditor = null
    const highlights = globalThis.CSS?.highlights
    if (highlights?.get('document-find-match') === marks) highlights?.delete('document-find-match')
    if (highlights?.get('document-find-current') === activeMark) highlights?.delete('document-find-current')
    marks = activeMark = undefined
    const selection = fallbackSelection?.startContainer.ownerDocument?.getSelection()
    if (selection?.rangeCount && selection.getRangeAt(0) === fallbackSelection) selection.removeAllRanges()
    fallbackSelection = undefined
  }

  function paint(reveal: boolean, rebuild = false) {
    const index = current.value - 1
    if (markedEditor) {
      options.editorMarks?.(markedEditor, matches[index], rebuild ? matches : undefined, reveal)
      return
    }
    const highlightRegistry = globalThis.CSS?.highlights
    const active = ranges[index]
    if (highlightRegistry && typeof Highlight !== 'undefined') {
      if (rebuild) {
        marks = new Highlight()
        for (const range of ranges) marks.add(range)
        highlightRegistry.set('document-find-match', marks)
      }
      if (active) {
        activeMark = new Highlight(active)
        activeMark.priority = 1
        highlightRegistry.set('document-find-current', activeMark)
      }
    } else if (active && reveal) {
      const selection = active.startContainer.ownerDocument?.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(active)
      fallbackSelection = active
    }
    const viewport = options.viewport.value
    if (reveal && active && viewport) {
      const rect = active.getBoundingClientRect()
      const bounds = viewport.getBoundingClientRect()
      const panel = bar.value?.panelBounds()
      const panelInColumn = panel && rect.left < panel.right && rect.right > panel.left ? panel : undefined
      const overlapsPanel = panelInColumn && rect.top < panelInColumn.bottom && rect.bottom > panelInColumn.top
      if (overlapsPanel || rect.top < bounds.top || rect.bottom > bounds.bottom) {
        const visibleTop = Math.max(bounds.top, panelInColumn?.bottom ?? bounds.top)
        viewport.scrollTop += rect.top - (visibleTop + bounds.bottom) / 2
      }
    }
  }

  function refresh(reveal = false) {
    clearHighlights()
    matches = []
    ranges = []
    if (open.value && query.value && options.available.value) {
      const editor = toRaw(options.editor.value)
      if (options.markdown.value) ranges = findRenderedDocumentMatches(options.markdown.value, query.value)
      else if (editor) {
        markedEditor = editor
        matches = findDocumentMatches(editor.state.doc.toString(), query.value)
      }
    }
    total.value = ranges.length || matches.length
    current.value = total.value ? 1 : 0
    if (total.value) paint(reveal, true)
  }

  async function show() {
    if (!options.available.value) return
    if (dismissActiveFind !== dismiss) dismissActiveFind?.()
    dismissActiveFind = dismiss
    open.value = true
    await nextTick()
    bar.value?.focusInput()
  }
  function close(returnFocus = true) {
    if (dismissActiveFind === dismiss) dismissActiveFind = undefined
    open.value = false
    query.value = ''
    refresh()
    if (returnFocus) void nextTick(() => bar.value?.focusToggle())
  }
  const dismiss = () => close(false)
  function step(direction: 1 | -1) {
    if (!total.value) return
    current.value = (current.value - 1 + direction + total.value) % total.value + 1
    paint(true)
  }

  function handleShortcut(event: KeyboardEvent) {
    if (!options.available.value || event.isComposing || !options.root.value?.isConnected) return
    const target = event.target
    const host = options.root.value.closest('.fp-root, .fpw-root') ?? options.root.value
    if (event.key === 'Escape' && open.value && target instanceof Node && host.contains(target)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      close()
      return
    }
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f') return
    const previews = [...document.querySelectorAll<HTMLElement>('.fp-root, .fpw-root')]
      .filter(element => element.getClientRects().length && !element.classList.contains('fp-leave-active'))
    const topmost = previews.reduce<HTMLElement | undefined>((front, candidate) =>
      !front || (Number(getComputedStyle(candidate).zIndex) || 0) >= (Number(getComputedStyle(front).zIndex) || 0)
        ? candidate : front, undefined)
    if (topmost ? topmost !== host : !(target instanceof Node && host.contains(target))) return
    event.preventDefault()
    event.stopImmediatePropagation()
    void show()
  }

  watch(query, () => refresh(true), { flush: 'post' })
  watch([options.available, options.markdown, options.editor, options.content], () => refresh(), { flush: 'post' })
  watch(options.fileKey, () => close(false))
  onMounted(() => window.addEventListener('keydown', handleShortcut, true))
  onBeforeUnmount(() => {
    window.removeEventListener('keydown', handleShortcut, true)
    dismiss()
  })
  return { bar, open, query, current, total, show, close, step }
}
