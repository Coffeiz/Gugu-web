<template>
  <div ref="tableHost" class="md-table-host">
    <div ref="root" class="md-view" :data-mermaid-ready="mermaidReady ? 'true' : 'false'" v-markdown-html="rendered" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { renderMarkdown, sanitizeHtml, sanitizeChatHtml } from '@/utils/markdown'
import { normalizeMarkdownMathSource, renderMarkdownMath } from '@/utils/chart/math'
import { cleanupMarkdownMermaid, createMermaidRenderLabels, renderMarkdownMermaid } from '@/utils/chart/mermaidRenderer'
import { createMarkdownTableViewport } from './markdownTableViewport'
import { createMarkdownStreamMotion } from './markdownStreamMotion'
import type { MarkdownMathLabels } from '@/utils/chart/math'

// 全站通用的 markdown 展示组件，统一 GuguChat 聊天 / 通知气泡 / 侧边栏通知中心的 md 输出样式。
// - text：原始 markdown 文本，用轻量 renderMarkdown 渲染；
// - html：已预渲染好的 HTML（如 GuguChat 的 hljs 代码高亮 / 流式渲染产物），优先使用。
// 字号用 em 相对父容器，各处只需在外层设 font-size，元素排版（间距/配色/代码块）保持一致。
const props = defineProps({
  text: { type: String, default: '' },
  html: { type: String, default: null },
  // 聊天路径：额外放行 gugu:// 动作链接（由 GuguChat onChatActionClick 处理）；其余仍严格消毒
  chat: { type: Boolean, default: false },
  // 由支持公式的展示入口显式开启。
  renderMath: { type: Boolean, default: false },
  streamMotion: { type: Boolean, default: false },
  preserveSmartBlocks: { type: Boolean, default: false },
})
const root = ref<HTMLElement | null>(null)
const tableHost = ref<HTMLElement | null>(null)
const mermaidReady = ref(false)
const { t, locale } = useI18n()
function createMathLabels(): MarkdownMathLabels {
  return {
    copy: t('chatUi.copy'), copied: t('chatUi.copied'), downloadPng: t('mermaidUi.formulaDownload'),
    showSource: t('mermaidUi.formulaSource'), showRendered: t('mermaidUi.formulaRendered'),
    renderFailed: t('mermaidUi.formulaRenderFailed'),
  }
}
let themeObserver: MutationObserver | null = null
let renderGeneration = 0
let tableControls: ReturnType<typeof createMarkdownTableViewport> | undefined

function wrapMarkdownTables(): void {
  if (!root.value || !tableHost.value) return
  for (const table of root.value.querySelectorAll<HTMLTableElement>('table')) {
    if (table.parentElement?.classList.contains('md-table-scroll')) continue
    const wrapper = document.createElement('div')
    wrapper.className = 'md-table-scroll'
    table.replaceWith(wrapper)
    wrapper.appendChild(table)
  }
  if (root.value.querySelector('.md-table-scroll > table')) {
    tableControls ??= createMarkdownTableViewport(tableHost.value, root.value)
    tableControls.refresh()
  } else {
    tableControls?.dispose()
    tableControls = undefined
  }
}

async function renderMermaidBlocks(): Promise<void> {
  const element = root.value
  if (!element) return
  const generation = ++renderGeneration
  mermaidReady.value = false
  try {
    await renderMarkdownMermaid(element, createMermaidRenderLabels(t), wrapMarkdownTables)
  } finally {
    if (generation === renderGeneration && element.isConnected) mermaidReady.value = true
  }
}
// html 预渲染 prop 同样不可信（来自后端/流式），也必须消毒——不能因「已是 HTML」就跳过
const rendered = computed(() =>
  props.html != null
    ? (props.chat ? sanitizeChatHtml(props.html) : sanitizeHtml(props.html))
    : renderMarkdown(props.renderMath ? normalizeMarkdownMathSource(props.text) : props.text))

// 用上一份已消毒的 HTML 比较，保留图表、输入框和展开区域的实时 DOM 状态。
let previousMarkup: HTMLTemplateElement | undefined
function patchSmartChildren(live: Node, previous: Node, next: Node) {
  const oldChildren = [...previous.childNodes]
  const newChildren = [...next.childNodes]
  const liveChildren = [...live.childNodes]
  newChildren.forEach((child, index) => {
    const old = oldChildren[index]
    const current = liveChildren[index]
    if (!current) { live.appendChild(child.cloneNode(true)); return }
    if (old?.isEqualNode(child)) return
    if (old instanceof HTMLElement && child instanceof HTMLElement && current instanceof HTMLElement
      && child.matches('.chat-smart-layout-view, .chat-smart-layout, .chat-smart-section')
      && old.cloneNode().isEqualNode(child.cloneNode())) {
      patchSmartChildren(current, old, child)
    } else live.replaceChild(child.cloneNode(true), current)
  })
  liveChildren.slice(newChildren.length).forEach(child => live.removeChild(child))
}

const updateStreamMotion = createMarkdownStreamMotion()

const vMarkdownHtml = {
  mounted(element: HTMLElement, { value }: { value: string }) { updateMarkup(element, value) },
  updated(element: HTMLElement, { value, oldValue }: { value: string; oldValue: string }) {
    if (value === oldValue) return
    updateMarkup(element, value)
    wrapMarkdownTables()
    // 在本次 DOM 写入后附加动画，避免指令随后替换刚创建的动画节点。
    if (props.streamMotion) updateStreamMotion(element, true)
  },
}
function updateMarkup(element: HTMLElement, value: string) {
  if (!props.preserveSmartBlocks) {
    element.innerHTML = value
    previousMarkup = undefined
    return
  }
  const next = document.createElement('template')
  next.innerHTML = value
  if (previousMarkup) patchSmartChildren(element, previousMarkup.content, next.content)
  else element.replaceChildren(next.content.cloneNode(true))
  previousMarkup = next
}

watch(() => props.streamMotion, (active) => {
  if (!active && root.value) updateStreamMotion(root.value, false)
}, { flush: 'post' })

watch([rendered, locale, () => props.renderMath, () => props.streamMotion], async () => {
  if (props.renderMath) await renderMarkdownMath(root.value, createMathLabels())
  await renderMermaidBlocks()
}, { flush: 'post' })

onMounted(() => {
  wrapMarkdownTables()
  if (props.streamMotion && root.value) updateStreamMotion(root.value, true)
  if (props.renderMath) renderMarkdownMath(root.value, createMathLabels())
  renderMermaidBlocks()
  themeObserver = new MutationObserver(() => renderMermaidBlocks())
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-family'] })
})

onBeforeUnmount(() => {
  renderGeneration++
  tableControls?.dispose()
  themeObserver?.disconnect()
  themeObserver = null
  cleanupMarkdownMermaid(root.value)
})
</script>

<style scoped>
.md-table-host { position: relative; min-width: 0; }
.md-view { font-size: inherit; line-height: 1.6; word-break: break-word; overflow-wrap: break-word; }
.md-view :deep(> :first-child) { margin-top: 0; }
.md-view :deep(> :last-child)  { margin-bottom: 0; }

.md-view :deep(p) { margin: 0 0 7px; line-height: 1.6; }

.md-view :deep(h1), .md-view :deep(h2), .md-view :deep(h3),
.md-view :deep(h4), .md-view :deep(h5), .md-view :deep(h6) {
  margin: 9px 0 5px; font-weight: 700; line-height: 1.3; color: var(--text-primary);
}
.md-view :deep(h1) { font-size: 1.18em; }
.md-view :deep(h2) { font-size: 1.1em; }
.md-view :deep(h3) { font-size: 1.04em; }
.md-view :deep(h4), .md-view :deep(h5), .md-view :deep(h6) { font-size: 1em; }

.md-view :deep(strong) { font-weight: 700; color: var(--text-primary); }
.md-view :deep(em) { font-style: italic; }
.md-view :deep(del) { text-decoration: line-through; opacity: 0.6; }
.md-view :deep(a) { color: var(--color-primary); text-decoration: underline; text-underline-offset: 2px; }
.md-view :deep(a:hover:not(.chat-object-card, .chat-smart-row, .chat-smart-button)) { opacity: 0.8; }

.md-view :deep(ul), .md-view :deep(ol) { margin: 4px 0 7px; padding-left: 18px; }
.md-view :deep(ul) { list-style: disc; }
.md-view :deep(ol) { list-style: decimal; }
.md-view :deep(li) { margin: 3px 0; line-height: 1.6; display: list-item; }
.md-view :deep(li > p) { margin: 0; }
.md-view :deep(li > ul), .md-view :deep(li > ol) { margin: 2px 0; }

.md-view :deep(.md-table-scroll) {
  max-width: 100%;
  margin: 7px 0;
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-inline: contain;
}
.md-view :deep(.md-table-scroll > table) { margin: 0; }

.md-view :deep(blockquote) {
  margin: 7px 0; padding: 2px 0 2px 10px;
  border-left: 2.5px solid var(--color-primary); color: var(--text-secondary);
}
.md-view :deep(hr) { border: none; border-top: 1px solid var(--content-divider); margin: 9px 0; }

.md-view :deep(table) { border-collapse: collapse; margin: 7px 0; width: 100%; font-size: 0.9em; }
.md-view :deep(th), .md-view :deep(td) { border: 1px solid var(--border-document-table); padding: 4px 7px; text-align: left; }
.md-view :deep(th) { background: var(--surface-soft); font-weight: 600; }
.md-view :deep(tr:nth-child(even) td) { background: var(--surface-soft-hover); }

.md-view :deep(img) { max-width: 100%; max-height: 240px; border-radius: 8px; object-fit: contain; display: block; margin: 4px 0; }

/* 代码块：GuguChat 的 hljs 渲染产物（.md-code-block + 头部语言标签 + 复制按钮 + token 配色）。
   轻量 renderMarkdown 产出的是裸 <pre><code>，由下面的 pre 兜底样式接管。 */
.md-view :deep(pre) { margin: 7px 0; padding: 9px 12px; overflow-x: auto; background: rgba(20,22,40,0.05); border-radius: 8px; }
.md-view :deep(pre code) { font-family: var(--font-mono, var(--font-family-mono)); background: none; color: var(--text-primary); padding: 0; border-radius: 0; font-size: 0.95em; line-height: 1.6; }
.md-view :deep(.md-mermaid) {
  width: 100%; margin: 9px 0; padding: 10px; box-sizing: border-box;
  overflow-x: auto; border: 1px solid var(--border-default);
  border-radius: 8px; background: var(--surface-card-solid); user-select: none;
}
.md-view :deep(.md-mermaid svg) { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.md-view :deep(.md-mermaid) { position: relative; cursor: default; touch-action: none; }
.md-view :deep(.md-mermaid-dragging) { cursor: grabbing; }
.md-view :deep(.md-mermaid-error) {
  white-space: pre-wrap; color: var(--text-secondary); font-family: var(--font-family-mono, monospace);
}
.md-view :deep(.md-code-block) { margin: 8px 0; border: 1px solid color-mix(in srgb, var(--action-primary) 22%, transparent); border-radius: 8px; overflow: hidden; background: transparent; font-size: 0.9em; }
.md-view :deep(.md-code-block pre) { margin: 0; background: none; border-radius: 0; }
.md-view :deep(.md-code-header) { display: flex; align-items: center; justify-content: space-between; min-height: 28px; box-sizing: border-box; padding: 5px 12px; background: color-mix(in srgb, var(--action-primary) 10%, transparent); border-bottom: 1px solid color-mix(in srgb, var(--action-primary) 16%, transparent); }
html[data-theme='dark'] .md-view:deep(.md-code-header) { background: rgba(255,255,255,0.05); border-bottom-color: rgba(255,255,255,0.09); }
html[data-theme='dark'] .md-view:deep(.md-code-block) { border-color: rgba(255,255,255,0.12); }
.md-view :deep(.md-code-lang) { margin-right: auto; font-size: 10px; font-weight: 600; color: var(--color-primary); opacity: 0.85; text-transform: lowercase; letter-spacing: 0.04em; }
.md-view :deep(.md-copy-btn) { font-size: 10px; font-weight: 600; color: var(--color-primary); background: none; border: none; cursor: pointer; padding: 0; opacity: 0.7; transition: opacity 0.15s; }
.md-view :deep(.md-copy-btn:hover) { opacity: 1; }
/* token 配色：跟思维面板笔记（mind-content.css）同一套主题变量映射，双主题通用——
   之前这里是一套硬编码浅色 hex 的孤本，暗色下注释发灰、变量色 #1e2028 直接隐形。
   不需要 mind-content.css 里那套"重复 class 提高优先级"的技巧——那是应付
   @tiptap/extension-code-block-lowlight 用 ProseMirror decoration 画高亮、把嵌套
   token 拍扁成一个 class 列表的问题；GuguChat 是 hljs.highlight() 直接出的真实
   嵌套 <span>，浏览器天然只认最内层，不会有那个问题。 */
.md-view :deep(.hljs-keyword), .md-view :deep(.hljs-literal),
.md-view :deep(.hljs-selector-tag), .md-view :deep(.hljs-tag) { color: var(--syntax-keyword); font-weight: 600; }
.md-view :deep(.hljs-string), .md-view :deep(.hljs-regexp),
.md-view :deep(.hljs-symbol), .md-view :deep(.hljs-bullet),
.md-view :deep(.hljs-addition) { color: var(--syntax-string); }
.md-view :deep(.hljs-comment), .md-view :deep(.hljs-quote),
.md-view :deep(.hljs-meta) { color: var(--syntax-comment); font-style: italic; }
.md-view :deep(.hljs-number), .md-view :deep(.hljs-attr),
.md-view :deep(.hljs-attribute), .md-view :deep(.hljs-deletion) { color: var(--syntax-property); }
.md-view :deep(.hljs-function), .md-view :deep(.hljs-name),
.md-view :deep(.hljs-type), .md-view :deep(.hljs-params) { color: var(--syntax-type); font-weight: 600; }
.md-view :deep(.hljs-title), .md-view :deep(.hljs-section),
.md-view :deep(.hljs-selector-id), .md-view :deep(.hljs-selector-class) { color: var(--syntax-type); font-weight: 600; }
.md-view :deep(.hljs-built_in), .md-view :deep(.hljs-builtin-name),
.md-view :deep(.hljs-link) { color: var(--syntax-string); opacity: 0.9; }
.md-view :deep(.hljs-variable), .md-view :deep(.hljs-template-variable) { color: var(--content-primary); }
.md-view :deep(.hljs-emphasis) { font-style: italic; }
.md-view :deep(.hljs-strong) { font-weight: 700; }
/* Diff/patch 保持整行淡底色，长行横向滚动时底色也覆盖完整代码宽度。 */
.md-view :deep(pre:has(> code:is(.language-diff, .language-patch))) {
  background: var(--diff-code-bg);
}
.md-view :deep(code:is(.language-diff, .language-patch)) {
  display: block; width: max-content; min-width: 100%;
}
.md-view :deep(code:is(.language-diff, .language-patch) :is(.hljs-addition, .hljs-deletion)) {
  display: inline-block; min-width: 100%; box-sizing: border-box;
}
.md-view :deep(code:is(.language-diff, .language-patch) .hljs-addition) {
  color: var(--diff-addition-fg); background: var(--diff-addition-bg);
}
.md-view :deep(code:is(.language-diff, .language-patch) .hljs-deletion) {
  color: var(--diff-deletion-fg); background: var(--diff-deletion-bg);
}
</style>
