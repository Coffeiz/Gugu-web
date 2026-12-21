// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { findDocumentMatches, findRenderedDocumentMatches } from '@/components/common/viewers/documentFind'
import { documentFindExtension, updateEditorFind } from '@/components/common/viewers/documentFindEditor'
import type { EditorView } from '@codemirror/view'

it('纯文本使用不区分大小写的字面匹配，并按编辑器偏移标记当前结果', () => {
  const text = '示例 A+B，其他字母 a+b'
  const matches = findDocumentMatches(text, 'a+b')
  expect(matches.map(({ from, to }) => text.slice(from, to))).toEqual(['A+B', 'a+b'])
  let state = EditorState.create({ doc: text, extensions: [documentFindExtension] })
  const editor = {
    get state() { return state },
    dispatch(transaction: TransactionSpec) { state = state.update(transaction).state },
  } as unknown as EditorView

  updateEditorFind(editor, matches[0], matches)
  expect(state.field(documentFindExtension).matches.size).toBe(2)
  updateEditorFind(editor, matches[1])
  expect(state.field(documentFindExtension).matches.size).toBe(2)
  expect(state.field(documentFindExtension).active.iter().from).toBe(matches[1]?.from)
  updateEditorFind(editor, undefined, [])
  expect(state.field(documentFindExtension).matches.size).toBe(0)
  expect(state.field(documentFindExtension).active.size).toBe(0)
})

it('Markdown 可跨行内加粗或链接查找，跳过隐藏内容和代码工具栏', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p>咕<strong>咕</strong>查找，<a>咕咕</a></p><p>查找</p><span aria-hidden="true">咕咕</span><div class="md-code-header">咕咕</div>'
  expect(findRenderedDocumentMatches(root, '咕咕').map(range => range.toString())).toEqual(['咕咕', '咕咕'])
  expect(findRenderedDocumentMatches(root, '咕咕查找').map(range => range.toString())).toEqual(['咕咕查找'])
})

it('共享查找栏响应快捷键、上下跳转、无匹配和 Escape', async () => {
  const { createApp, defineComponent, h, nextTick, ref } = await import('vue')
  const { createI18n } = await import('vue-i18n')
  const { default: DocumentFindBar } = await import('@/components/common/viewers/DocumentFindBar.vue')
  const { useDocumentFind } = await import('@/components/common/viewers/useDocumentFind')
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp(defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null)
      const markdown = ref<HTMLElement | null>(null)
      const find = useDocumentFind({
        available: ref(true), root, markdown, viewport: ref(null), editor: ref(null),
        content: () => null, fileKey: () => 'synthetic.md',
      })
      return () => h('div', { ref: root }, [
        h(DocumentFindBar, {
          ref: find.bar, open: find.open.value, current: find.current.value, total: find.total.value,
          modelValue: find.query.value, 'onUpdate:modelValue': value => { find.query.value = value },
          onOpen: find.show, onClose: find.close, onStep: find.step,
        }),
        h('p', { ref: markdown }, '咕咕查找与咕咕预览'),
      ])
    },
  })).use(createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': { viewerUi: {
    findInDocument: '在文档中查找', findPrevious: '上一处', findNext: '下一处',
    findCount: '{current} / {total}', findNoMatches: '无匹配结果',
  }, sharedUi: { close: '关闭' } } } }))
  app.mount(host)
  try {
    const shortcut = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true })
    host.firstElementChild!.dispatchEvent(shortcut)
    await nextTick()
    expect(shortcut.defaultPrevented).toBe(true)
    const input = host.querySelector('input')!
    expect(document.activeElement).toBe(input)
    input.value = '咕咕'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    const count = () => host.querySelector('[role="status"]')?.textContent?.trim()
    expect(count()).toBe('1 / 2')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await nextTick()
    expect(count()).toBe('2 / 2')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
    await nextTick()
    expect(count()).toBe('1 / 2')
    input.value = '不存在'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(count()).toBe('无匹配结果')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    expect(host.querySelector('input')).toBeNull()
  } finally {
    app.unmount()
    host.remove()
  }
})
