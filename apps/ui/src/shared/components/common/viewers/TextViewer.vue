<template>
  <div ref="viewerRoot" class="tv-wrap">
    <DocumentFindBar v-if="findAvailable" ref="findBar" v-model="findQuery"
      :open="findOpen" :current="findCurrent" :total="findTotal"
      :can-edit="isMarkdownFile && editable && !editing"
      @open="openFind" @close="closeFind()" @step="stepFind" @edit="startEdit" />
    <div v-if="loading" class="tv-status">
      <div class="tv-spinner" />
      <span>{{ t('viewerUi.loading') }}</span>
    </div>
    <div v-else-if="error" class="tv-status tv-error">
      <Icon name="status.warning" :size="28" style="opacity:.5" />
      <span>{{ error }}</span>
    </div>
    <template v-else-if="isHtmlFile">
      <div class="tv-html-toolbar">
        <div class="tv-html-tabs" role="tablist">
          <button class="tv-html-tab" :class="{ active: htmlMode === 'preview' }" role="tab" :aria-selected="htmlMode === 'preview'" @click="htmlMode = 'preview'">{{ t('viewerUi.preview') }}</button>
          <button class="tv-html-tab" :class="{ active: htmlMode === 'source' }" role="tab" :aria-selected="htmlMode === 'source'" @click="htmlMode = 'source'">{{ t('viewerUi.source') }}</button>
        </div>
        <div class="tv-html-actions">
          <template v-if="htmlMode === 'preview'">
            <button v-if="pendingHtmlImages" class="tv-html-tab" type="button" :disabled="readingHtmlImages"
              @click="loadHtmlImages">{{ t('viewerUi.localImages') }}</button>
            <button v-for="step in htmlHistorySteps" :key="step.direction" type="button" class="tv-html-history"
              :title="t(step.label)" :aria-label="t(step.label)" :disabled="!htmlHistory[step.key]"
              @click="traverseHtmlPreview(step.direction)">
              <Icon :name="step.icon" :size="14" />
            </button>
          </template>
          <RefreshButton
            v-if="sourceText === null"
            class="tv-html-refresh"
            :disabled="loading"
            :title="t('viewerUi.refresh')"
            @click="emit('refresh')"
          />
        </div>
      </div>
      <div v-if="htmlMode === 'preview'" ref="htmlPreview" class="tv-html-preview" :class="{ 'is-loading': !htmlPreviewLoaded }">
        <div v-if="htmlPreviewDocument && htmlCanvas" class="tv-html-canvas-fit" :style="htmlCanvasFitStyle">
          <iframe
            class="tv-html-frame tv-html-frame-canvas"
            sandbox="allow-scripts allow-forms"
            v-bind="htmlFrameSource"
            :style="htmlCanvasFrameStyle"
            @load="!desktopPreview && onHtmlPreviewLoad()"
            referrerpolicy="no-referrer"
            :title="t('viewerUi.htmlPreview')"
          />
        </div>
        <iframe
          v-else-if="htmlPreviewDocument"
          class="tv-html-frame"
          sandbox="allow-scripts allow-forms"
          v-bind="htmlFrameSource"
          @load="!desktopPreview && onHtmlPreviewLoad()"
          referrerpolicy="no-referrer"
          :title="t('viewerUi.htmlPreview')"
        />
        <div v-if="htmlFrameFailed" class="tv-html-loading" role="alert">
          <span>{{ t('pageUi.previewFailed') }}</span>
          <button class="tv-html-tab" type="button" @click="htmlFrameVersion++">{{ t('viewerUi.refresh') }}</button>
        </div>
        <div v-else-if="!htmlPreviewLoaded" class="tv-html-loading" role="status" aria-live="polite">
          <div class="tv-spinner" />
          <span>{{ t('viewerUi.loading') }}</span>
        </div>
      </div>
      <div v-else class="tv-edit-cm-wrap">
        <Codemirror
          v-model="editText" :extensions="cmExtensions" :disabled="!canEditContent" :indent-with-tab="true"
          @ready="onCmReady" @change="scheduleAutoSave"
        />
      </div>
      <span v-if="saveError" class="tv-edit-error" role="alert">{{ saveError }}</span>
    </template>
    <!-- 代码类扩展名：直接就是 CodeMirror，没有单独的只读预览态——它本身就能当预览用
         （虚拟滚动+增量分词，大文件不卡）。真实文件可编辑，改动自动保存（防抖）；聊天附件等
         非真实文件只读（:disabled，CodeMirror 自己处理成 editable:false + readOnly:true）。 -->
    <template v-else-if="isCodeExt">
      <div class="tv-edit-cm-wrap">
        <Codemirror
          v-model="editText" :extensions="cmExtensions" :disabled="!canEditContent" :indent-with-tab="true"
          @ready="onCmReady" @change="scheduleAutoSave"
        />
      </div>
      <span v-if="saveError" class="tv-edit-error" role="alert">{{ saveError }}</span>
    </template>
    <!-- Markdown 编辑复用 CodeMirror 的语法高亮。 -->
    <template v-else-if="editing && isMarkdownFile">
      <div class="tv-edit-cm-wrap" @keydown.capture="onMarkdownSaveKey">
        <Codemirror
          v-if="mdEditorReady"
          v-model="editText" :extensions="cmExtensions" :disabled="!canEditContent || saving"
          @ready="onCmReady"
        />
        <div v-else class="tv-editor-loading">{{ t('viewerUi.markdownHighlighting') }}</div>
      </div>
      <div class="tv-edit-bar">
        <span v-if="saveError" class="tv-edit-error">{{ saveError }}</span>
        <button class="tv-edit-btn" :disabled="saving" @click="cancelEdit">{{ t('viewerUi.cancel') }}</button>
        <button class="tv-edit-btn tv-edit-save" :disabled="saving" @click="saveEdit">{{ saving ? t('viewerUi.saving') : t('viewerUi.save') }}</button>
      </div>
    </template>
    <div v-else ref="tvScroll" class="tv-scroll" @scroll="onScroll">
      <!-- Markdown 渲染；txt/代码类扩展名走上面的 CodeMirror，不会落到这里 -->
      <div v-if="mdHtml" ref="mdRoot" class="tv-md" v-html="mdHtml" @click="onMdClick" />
    </div>
    <SelectionToolbar v-if="pathFile || fileContext?.filePath" :read="readFileSelection" />
  </div>
</template>

<script setup lang="ts">
import type { EditorView } from '@codemirror/view'
import { ref, shallowRef, watch, nextTick, computed, defineAsyncComponent, onMounted, onBeforeUnmount, type PropType } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import DocumentFindBar from './DocumentFindBar.vue'
import { useDocumentFind } from './useDocumentFind'
import SelectionToolbar from '../selection/SelectionToolbar.vue'
import { readRenderedSelection } from '../selection/selectionDraft'
import Icon from '@/components/common/icons/Icon.vue'
import RefreshButton from '@/components/common/controls/RefreshButton.vue'
import { filesApi } from '@/services/api'
import { usePathFileAccess } from '@/services/pathFileAccess'
import { getAccountBoundaryEpoch } from '@/utils/accountBoundary'
import { DEFAULT_DOCUMENT_FONT_SIZE } from '@/utils/documentFontSizePreference'
import { sanitizeHtml, sanitizeMarkdownPreviewHtml, splitYamlFrontmatter } from '@/utils/markdown'
import {
  downloadMarkdownMathPng,
  normalizeMarkdownMathSource,
  prepareLatexCodeForMath,
  renderMarkdownMath,
  toggleMarkdownMathSource,
  type MarkdownMathLabels,
} from '@/utils/chart/math'
import { createMarkdownTableViewport } from '../content/markdownTableViewport'
import { cleanupMarkdownMermaid, createMermaidRenderLabels, renderMarkdownMermaid } from '@/utils/chart/mermaidRenderer'
import { useFilesCacheStore, type FileMeta } from '@/stores/filesCache'
import { usePreviewStore, isPreviewable, isTextMime, isImageExt } from '@/stores/preview'
import { useUiStore } from '@/stores/ui'
import { isRelativeFileLink } from '@/utils/fileLinks'
import { createHtmlPreviewDocument, groupRelativeImages, previewImageBatches, previewImageData, inspectPreviewImages } from '@/utils/htmlPreview'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { errorMessage, showAppError } from '@/composables/core/useAppToast'

const pathFilesApi = usePathFileAccess()

const { t, locale } = useI18n()
function createMathLabels(): MarkdownMathLabels {
  return {
    copy: t('chatUi.copy'), copied: t('chatUi.copied'), downloadPng: t('mermaidUi.formulaDownload'),
    showSource: t('mermaidUi.formulaSource'), showRendered: t('mermaidUi.formulaRendered'),
    renderFailed: t('mermaidUi.formulaRenderFailed'),
  }
}

// CodeMirror 全部延迟加载：TextViewer 从 FloatPreviewWindow 静态引入，FloatPreviewWindow
// 又从 DefaultLayout 静态引入（基本每个登录页都会经过这条链路）——顶层 import codemirror/
// vue-codemirror 会把这些包打进所有用户都要下载的主 chunk，不管有没有用过预览/编辑。跟这个
// 文件里 hljs/marked 已有的做法一致，只在真正点了「编辑」且是代码类扩展名时才动态加载。
const Codemirror = defineAsyncComponent(() => import('vue-codemirror').then(m => m.Codemirror))
let CM: any = null   // 加载完后缓存 { EditorView, basicSetup }，见 ensureCm()

const props = defineProps({
  blobUrl:  { type: String, default: null },
  ext:      { type: String, default: null },
  fontSize: { type: Number, default: DEFAULT_DOCUMENT_FONT_SIZE },
  // 文件标识：滚动位置按它存进 localStorage，刷新（重载/组件重建）后据此还原
  fileKey:  { type: String, default: null },
  // 文件库预览时用于解析 Markdown 相对链接；聊天附件等非文件库内容不传此值。
  fileContext: { type: Object as PropType<(Partial<FileMeta> & { workspaceFile?: Parameters<typeof pathFilesApi.contentUrl>[0] }) | null>, default: null },
  // 虚拟文档（例如用户人格文件）不属于文件库，但复用同一套 Markdown 预览/编辑器。
  sourceText: { type: String, default: null },
  saveSource: { type: Function as PropType<(content: string) => Promise<void> | void>, default: null },
  readOnly: { type: Boolean, default: false },
})

const emit = defineEmits<{
  'content-saved': [content: string, fileKey: string | null, version?: number]
  refresh: []
}>()

const contentVersions = new Map<string, number>()
const contentSaveQueues = new Map<string, Promise<void>>()
function initialContentVersion(filePath: string): number {
  const cached = contentVersions.get(filePath)
  if (cached != null) return cached
  if (props.fileContext?.filePath === filePath && props.fileContext?.version != null) {
    contentVersions.set(filePath, props.fileContext.version)
    return props.fileContext.version
  }
  throw new Error('缺少文件版本，请重新打开文件后再保存')
}
function saveFileContent(filePath: string, content: string) {
  initialContentVersion(filePath)
  const previous = contentSaveQueues.get(filePath) ?? Promise.resolve()
  const request = previous.then(async () => {
    const saved = await filesApi.saveContent(filePath, content, initialContentVersion(filePath))
    contentVersions.set(filePath, saved.version)
    filesCache.updateFile(filePath, saved)
    emit('content-saved', content, filePath, saved.version)
    return saved
  })
  contentSaveQueues.set(filePath, request.then(() => undefined, () => undefined))
  return request
}

const router = useRouter()
const previewStore = usePreviewStore()
const uiStore = useUiStore()
const filesCache = useFilesCacheStore()

const viewerRoot = ref<HTMLElement | null>(null)
const tvScroll = ref<HTMLElement | null>(null)   // .tv-scroll 滚动容器
const mdRoot = ref<HTMLElement | null>(null)
let themeObserver: MutationObserver | null = null

let tableControls: ReturnType<typeof createMarkdownTableViewport> | undefined
let tableContent: HTMLElement | null = null
function refreshTableControls() {
  if (mdRoot.value !== tableContent) {
    tableControls?.dispose()
    tableControls = undefined
    tableContent = mdRoot.value
  }
  if (!tableContent || !viewerRoot.value || !tvScroll.value) return
  tableControls ??= createMarkdownTableViewport(viewerRoot.value, tableContent, tvScroll.value)
  tableControls.refresh()
}

// 关闭后重开仍可使用旧的阅读记录；同次刷新优先使用当前视口的实时位置。
const _posKey = () => (props.fileKey != null ? 'tvpos:' + props.fileKey : null)
let _saveQueued = false
let loadRevision = 0
let pendingScroll: { top: number; left: number } | undefined
let hasLoadedText = false

function onScroll() {
  const viewport = tvScroll.value
  const key = _posKey()
  if (!key || !viewport || _saveQueued) return
  _saveQueued = true
  requestAnimationFrame(() => {
    _saveQueued = false
    if (viewport !== tvScroll.value || key !== _posKey()) return
    try { localStorage.setItem(key, String(Math.round(viewport.scrollTop))) } catch {}
  })
}

function restoreTextScroll(viewport: HTMLElement | null | undefined) {
  if (!viewport || !pendingScroll) return
  viewport.scrollTop = pendingScroll.top
  viewport.scrollLeft = pendingScroll.left
  pendingScroll = undefined
}

// highlight.js 按需注册的语言
const LANG_LOADERS: Record<string, () => Promise<any>> = {
  javascript: () => import('highlight.js/lib/languages/javascript'),
  typescript: () => import('highlight.js/lib/languages/typescript'),
  css:        () => import('highlight.js/lib/languages/css'),
  xml:        () => import('highlight.js/lib/languages/xml'),
  python:     () => import('highlight.js/lib/languages/python'),
  yaml:       () => import('highlight.js/lib/languages/yaml'),
  bash:       () => import('highlight.js/lib/languages/bash'),
  json:       () => import('highlight.js/lib/languages/json'),
  scss:       () => import('highlight.js/lib/languages/scss'),
}

// 常见扩展名保留语法高亮；未知但被后端标为 text/* 的自定义文件也走同样的文本编辑能力。
const EDITABLE_EXTS = new Set([
  'md', 'txt', 'json', 'csv', 'yaml', 'yml', 'log', 'py', 'js', 'mjs', 'cjs', 'ts', 'mts', 'cts', 'tsx', 'jsx',
  'vue', 'html', 'htm', 'css', 'scss', 'java', 'go', 'rs', 'c', 'cpp', 'h', 'hpp', 'sh',
  'sql', 'xml', 'toml', 'ini', 'conf', 'env', 'example', 'tex', 'lrc', 'srt', 'ass', 'ssa', 'vtt',
  'sub', 'sbv', 'smi', 'ttml', 'dfxp', 'scc', 'cue', 'm3u', 'm3u8', 'pls',
])
// 新增的歌词/字幕与未知扩展名支持只读预览；后端正文保存接口尚未开放这些扩展名。
const READ_ONLY_TEXT_EXTS = new Set([
  'lrc', 'srt', 'ass', 'ssa', 'vtt', 'sub', 'sbv', 'smi', 'ttml', 'dfxp', 'scc',
  'cue', 'm3u', 'm3u8', 'pls',
])

// 扩展名 → CodeMirror 语言扩展的按需 loader（编辑用，跟 highlight.js 的语言加载器是两套独立映射：
// CM6 按语言拆成独立小包，命名和覆盖范围跟 highlight.js 不是一一对应，且 CM6 官方包覆盖了 hljs 这边
// 没接的 java/go/rust/cpp/sql，编辑时能比只读预览多几种语言的高亮）。没在这张表里的扩展名
// （csv/log/toml/ini/conf/env/tex）用 CodeMirror 编辑但不高亮，比之前退回纯 textarea 依然要好
// （撤销栈、多光标、大文件不卡这些能力还在，只是没有配色）。
const CM_LANG_LOADERS: Record<string, (source?: string) => Promise<any>> = {
  JS:   () => import('@codemirror/lang-javascript').then(m => m.javascript()),
  JSX:  () => import('@codemirror/lang-javascript').then(m => m.javascript({ jsx: true })),
  TS:   () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true })),
  TSX:  () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true, jsx: true })),
  PY:   () => import('@codemirror/lang-python').then(m => m.python()),
  CSS:  () => import('@codemirror/lang-css').then(m => m.css()),
  SCSS: () => import('@codemirror/lang-css').then(m => m.css()),
  HTML: () => import('@codemirror/lang-html').then(m => m.html()),
  HTM:  () => import('@codemirror/lang-html').then(m => m.html()),
  VUE:  () => import('@codemirror/lang-html').then(m => m.html()),   // 没有成熟的 vue SFC 语言包，html 近似
  JSON: () => import('@codemirror/lang-json').then(m => m.json()),
  YAML: () => import('@codemirror/lang-yaml').then(m => m.yaml()),
  YML:  () => import('@codemirror/lang-yaml').then(m => m.yaml()),
  XML:  () => import('@codemirror/lang-xml').then(m => m.xml()),
  SQL:  () => import('@codemirror/lang-sql').then(m => m.sql()),
  JAVA: () => import('@codemirror/lang-java').then(m => m.java()),
  GO:   () => import('@codemirror/lang-go').then(m => m.go()),
  RS:   () => import('@codemirror/lang-rust').then(m => m.rust()),
  C:    () => import('@codemirror/lang-cpp').then(m => m.cpp()),
  CPP:  () => import('@codemirror/lang-cpp').then(m => m.cpp()),
  H:    () => import('@codemirror/lang-cpp').then(m => m.cpp()),
  HPP:  () => import('@codemirror/lang-cpp').then(m => m.cpp()),
  SH:   () => Promise.all([import('@codemirror/legacy-modes/mode/shell'), import('@codemirror/language')])
                .then(([{ shell }, { StreamLanguage }]) => StreamLanguage.define(shell)),
  MD:   async (source = '') => {
    const [{ markdown }, { LanguageDescription, LanguageSupport, StreamLanguage }] = await Promise.all([
      import('@codemirror/lang-markdown'),
      import('@codemirror/language'),
    ])
    const language = (name: string, alias: string[], load: () => Promise<any>) =>
      LanguageDescription.of({ name, alias, load })
    const codeLanguages = [
      language('javascript', ['js', 'mjs', 'cjs', 'jsx'], () => import('@codemirror/lang-javascript').then(m => m.javascript())),
      language('typescript', ['ts', 'mts', 'cts', 'tsx'], () => import('@codemirror/lang-javascript').then(m => m.javascript({ typescript: true }))),
      language('python', ['py'], () => import('@codemirror/lang-python').then(m => m.python())),
      language('json', [], () => import('@codemirror/lang-json').then(m => m.json())),
      language('css', [], () => import('@codemirror/lang-css').then(m => m.css())),
      language('html', ['xml'], () => import('@codemirror/lang-html').then(m => m.html())),
      language('yaml', ['yml'], () => import('@codemirror/lang-yaml').then(m => m.yaml())),
      language('sql', [], () => import('@codemirror/lang-sql').then(m => m.sql())),
      language('shell', ['bash', 'sh'], () => import('@codemirror/legacy-modes/mode/shell')
        .then(({ shell }) => new LanguageSupport(StreamLanguage.define(shell)))),
    ]
    const fencedNames = [...source.matchAll(/```\s*([\w+#-]+)/g)].map(match => match[1].toLowerCase())
    await Promise.all(codeLanguages
      .filter(description => fencedNames.some(name => description.alias.includes(name) || description.name === name))
      .map(description => description.load()))
    return markdown({ codeLanguages })
  },
}

const mdHtml      = ref<string | null>(null)
const rawText     = ref('')   // 源文本（md 勾选任务框改写 [ ]↔[x]、md 编辑模式的保存基于这个）
let markdownBodyStartLine = 0
// 文件库正文按 filePath 保存；聊天附件和虚拟文档使用各自的内容入口。
const isRealFile = computed(() => typeof props.fileContext?.filePath === 'string' && !!props.fileContext.filePath)
const isVirtualDocument = computed(() => props.sourceText !== null && !!props.saveSource)
const pathFile = computed(() => props.fileContext?.workspaceFile)
const isStoredFile = computed(() => isRealFile.value || !!pathFile.value)
const isEditableDocument = computed(() => isStoredFile.value || isVirtualDocument.value)
const canEditContent = computed(() => isEditableDocument.value && !props.readOnly && !READ_ONLY_TEXT_EXTS.has((props.ext || '').toLowerCase()))
// 可交互勾选 = md 文件 + 真实文件
const savable  = computed(() => /^(md|markdown)$/i.test(props.ext || '') && isStoredFile.value && !props.readOnly)
// 可编辑 = 后端认得的文本类扩展名 + 真实文件（md 走「编辑」按钮切换态用得到；txt/代码类扩展名
// 不看这个——它们不管是不是真实文件都直接显示 CodeMirror，只是能不能保存的区别，见 isCodeExt）
// 无扩展名文件（.gitignore/.env 等点文件）同属纯文本：没有 ext 也没有 MIME 可判，直接放行。
const isTextDocument = computed(() =>
  !!pathFile.value || !(props.ext || '').trim() ||
  EDITABLE_EXTS.has((props.ext || '').toLowerCase()) || isTextMime(props.fileContext?.mimeType))
const editable = computed(() => isTextDocument.value && canEditContent.value)
const isMarkdownFile = computed(() => /^(md|markdown)$/i.test(props.ext || ''))
const isHtmlFile = computed(() => /^(html|htm)$/i.test(props.ext || ''))
const htmlMode = ref<'preview' | 'source'>('preview')
const htmlPreviewLoaded = ref(false)
const htmlPreview = ref<HTMLElement | null>(null)
const htmlPreviewSize = ref({ width: 0, height: 0 })
let htmlPreviewObserver: ResizeObserver | null = null
const htmlCanvas = computed(() => {
  // 固定尺寸画布常用 50% 定位后由脚本缩放。脚本在安全预览里禁用，因此识别这种
  // CSS 约定并由预览器接管适配；普通响应式页面继续使用 iframe 的实际视口尺寸。
  const rule = editText.value.match(/#stage\s*\{([^}]*)\}/i)?.[1]
  if (!rule || !/position\s*:\s*absolute\b/i.test(rule)
    || !/left\s*:\s*50%\s*;?/i.test(rule) || !/top\s*:\s*50%\s*;?/i.test(rule)
    || !/transform-origin\s*:\s*center\s+center\b/i.test(rule)) return null
  const width = Number(rule.match(/\bwidth\s*:\s*(\d+(?:\.\d+)?)px\b/i)?.[1])
  const height = Number(rule.match(/\bheight\s*:\s*(\d+(?:\.\d+)?)px\b/i)?.[1])
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 ? { width, height } : null
})
const htmlCanvasScale = computed(() => {
  const canvas = htmlCanvas.value
  if (!canvas || !htmlPreviewSize.value.width || !htmlPreviewSize.value.height) return 1
  return Math.min(htmlPreviewSize.value.width / canvas.width, htmlPreviewSize.value.height / canvas.height)
})
const htmlCanvasFitStyle = computed(() => {
  const canvas = htmlCanvas.value
  if (!canvas) return undefined
  return {
    width: `${canvas.width * htmlCanvasScale.value}px`,
    height: `${canvas.height * htmlCanvasScale.value}px`,
  }
})
const htmlCanvasFrameStyle = computed(() => {
  const canvas = htmlCanvas.value
  if (!canvas) return undefined
  return {
    width: `${canvas.width}px`,
    height: `${canvas.height}px`,
    transform: `scale(${htmlCanvasScale.value})`,
  }
})
const htmlHistorySteps = [
  { direction: -1, key: 'back', label: 'files.back', icon: 'action.chevron-back' },
  { direction: 1, key: 'forward', label: 'files.forward', icon: 'action.chevron-next' },
] as const
const htmlHistory = ref({ back: false, forward: false })
function traverseHtmlPreview(direction: -1 | 0 | 1) {
  htmlPreview.value?.querySelector('iframe')?.contentWindow?.postMessage({
    type: 'gugu-html-preview-traverse', direction,
  }, '*')
}
let htmlScroll = { left: 0, top: 0 }
const htmlPreviewDocument = ref('')
const desktopPreview = document.documentElement.dataset.desktopShell === 'true'
const htmlFrameVersion = ref(0)
const htmlFrameSource = computed(() => desktopPreview
  ? { src: '/html-preview.html', key: htmlFrameVersion.value }
  : { srcdoc: htmlPreviewDocument.value, credentialless: '', key: htmlFrameVersion.value })
function onHtmlScroll(event: MessageEvent) {
  const frame = htmlPreview.value?.querySelector('iframe')
  if (!frame || event.source !== frame.contentWindow || event.origin !== 'null') return
  const { type, left, top, back, forward } = event.data ?? {}
  if (desktopPreview && type === 'gugu-html-preview-ready') {
    event.ports[0]?.postMessage(htmlPreviewDocument.value)
    event.ports[0]?.close()
  }
  if (!htmlPreviewLoaded.value && type === 'gugu-html-preview-loaded') onHtmlPreviewLoad()
  if (type === 'gugu-html-preview-history' && typeof back === 'boolean' && typeof forward === 'boolean')
    htmlHistory.value = { back, forward }
  if (type === 'gugu-html-preview-scroll' && Number.isFinite(left) && Number.isFinite(top))
    htmlScroll = { left, top }
}
const htmlFrameFailed = ref(false)
watch([htmlFrameVersion, htmlPreviewLoaded, htmlPreviewDocument], (_, __, onCleanup) => {
  htmlFrameFailed.value = false
  if (!htmlPreviewDocument.value || htmlPreviewLoaded.value) return
  const timeout = window.setTimeout(() => { htmlFrameFailed.value = true }, 15000)
  onCleanup(() => window.clearTimeout(timeout))
})
function onHtmlPreviewLoad() {
  htmlHistory.value = { back: false, forward: false }
  traverseHtmlPreview(0)
  htmlPreviewLoaded.value = true
}
// 代码/纯文本扩展名（txt 并入 CodeMirror 路径，见 2026-09-03：txt 没有预览价值，还顺带拿到
// 行号、撤销栈和自动保存）：不分真实文件/聊天附件、不分编辑/预览，一律直接显示 CodeMirror。
// 只有 md 保留「渲染预览 + 编辑」双视图——渲染后的排版本身就是预览价值。
const isCodeExt = computed(() => {
  return isTextDocument.value && !isMarkdownFile.value
})
const loading     = ref(false)
const error       = ref<string | null>(null)

// ── 编辑模式：仅 md 有「渲染预览 + 编辑」切换态；txt/代码类见 isCodeExt（没有切换态） ──
const editing   = ref(false)
const mdEditorReady = ref(false)
const editText  = ref('')
const saving    = ref(false)
const saveError = ref('')

// CodeMirror 通过对象身份定位文档节点，选区查询不能让 Vue 深度代理视图树。
const cmView = shallowRef<EditorView | null>(null)
const cmExtensions = ref<any[]>([])     // 基础扩展 + 按需加载的语言扩展（CM6 扩展类型复杂，标 any）
let editorFind: typeof import('./documentFindEditor') | undefined
const findAvailable = computed(() => !loading.value && !error.value && !isHtmlFile.value && (isMarkdownFile.value || isCodeExt.value))
const { bar: findBar, open: findOpen, query: findQuery, current: findCurrent, total: findTotal,
  show: openFind, close: closeFind, step: stepFind } = useDocumentFind({
  available: findAvailable, root: viewerRoot, markdown: mdRoot, viewport: tvScroll, editor: cmView,
  content: () => isMarkdownFile.value && !editing.value ? mdHtml.value : editText.value,
  fileKey: () => props.fileKey,
  editorMarks: (...args) => editorFind?.updateEditorFind(...args),
})
let cmLoadSeq = 0

// vue-codemirror 的 <Codemirror> 组件内部本来就默认带了一份 basicSetup（含行号+代码折叠两个
// gutter），跟组件本身无关、不受 :extensions 传参影响；不要自己再传 basicSetup（或任何行号类
// 扩展），只在 :extensions 里加主题和语法高亮配色，行号/折叠/撤销栈交给组件内置的那份就够。
async function ensureCm() {
  if (!CM) {
    const [{ EditorView, keymap }, { syntaxHighlighting }, { classHighlighter }] = await Promise.all([
      import('@codemirror/view'),
      import('@codemirror/language'),
      import('@lezer/highlight'),
    ])
    // 不能设为 fallback：vue-codemirror 的 basicSetup 自带默认高亮，fallback 会让它压过 tok-* 配色。
    CM = { EditorView, keymap, highlighting: syntaxHighlighting(classHighlighter) }
  }
  return CM
}

async function loadCmExtensions(ext: string, source = '') {
  const cm = await ensureCm()
  const [{ acceptCompletion }, find] = await Promise.all([import('@codemirror/autocomplete'), import('./documentFindEditor')])
  editorFind = find
  const theme = cm.EditorView.theme({
    '&': { height: '100%', fontSize: 'var(--tv-font-size)' },
    '&.cm-focused': { outline: 'none' },
    '.cm-content': {
      fontFamily: "var(--font-family-mono)",
      textDecoration: 'none', whiteSpace: 'pre-wrap',
    },
    '.cm-line, .cm-line *': { textDecoration: 'none !important', whiteSpace: 'pre-wrap' },
    '.cm-scroller': { overflow: 'auto' },
  })
  const loader = CM_LANG_LOADERS[(ext || '').toUpperCase()]
  const langExt = loader ? await loader(source) : null
  cmExtensions.value = [theme, cm.EditorView.lineWrapping, cm.highlighting, find.documentFindExtension, ...(langExt ? [langExt] : []),
    // 补全菜单打开时 Tab 接受当前项；没有补全时由 CodeMirror 默认缩进处理。
    cm.keymap.of([{ key: 'Tab', run: acceptCompletion }]),
  ]
}
function readFileSelection() {
  const view = cmView.value
  const file = pathFile.value
  const filePath = props.fileContext?.filePath
  if (!file && !filePath) return null
  const resolve = async () => {
    const target = file ?? (filePath ? (await filesApi.location(filePath)).pathFile : undefined)
    if (!target) throw new Error(t('mindUi.referenceMissing'))
    return pathFilesApi.reference(target)
  }
  if (!view?.hasFocus || !viewerRoot.value?.contains(view.dom)) {
    const snapshot = readRenderedSelection(mdRoot.value)
    return snapshot && { ...snapshot, location: file?.relativePath ?? filePath!, resolve }
  }
  const { from, to, empty } = view.state.selection.main
  const rect = view.coordsAtPos(from)
  if (empty || !rect) return null
  const doc = view.state.doc
  const first = doc.lineAt(from)
  const last = doc.lineAt(to)
  return {
    position: { x: rect.left, y: rect.top },
    location: `${file?.relativePath ?? filePath}:${first.number}:${from - first.from + 1}–${last.number}:${to - last.from + 1}`,
    content: doc.sliceString(from, to),
    unsaved: doc.toString() !== rawText.value,
    version: filePath ? contentVersions.get(filePath) ?? props.fileContext?.version : undefined,
    resolve,
  }
}

function onCmReady({ view }: { view: EditorView }) {
  cmView.value = view
  const revision = loadRevision
  requestAnimationFrame(() => {
    if (revision === loadRevision && cmView.value === view) restoreTextScroll(view.scrollDOM)
  })
}

// 代码文件自动保存（防抖，改一下等 800ms 没有新改动再存，不是敲一个字符存一次）。fileKey/待存
// 内容在「排队时」（每次改动都会重新排一次）就地闭包捕获，不是等定时器触发才现读——就算这中间
// 文件被切走（props.fileKey/editText 已经变成新文件的），排队中的这次还是会把旧文件的旧内容存
// 到旧文件自己的 id 上，不会存错文件。没有保存中/已保存的 UI 提示；失败后在编辑器内显示错误。
let autoSaveTimer: ReturnType<typeof setTimeout> | null = null

function scheduleAutoSave(content = editText.value) {
  if (!canEditContent.value || !isStoredFile.value) return
  if (autoSaveTimer) clearTimeout(autoSaveTimer)
  const save = captureStoredFileSave()
  autoSaveTimer = setTimeout(() => { autoSaveTimer = null; void doAutoSave(save, content) }, 800)
}
let pathSaveQueue = Promise.resolve()
function captureStoredFileSave(): (content: string) => Promise<unknown> {
  const target = pathFile.value
  const filePath = props.fileContext?.filePath ?? ''
  if (!target) {
    if (!filePath) throw new Error('文件路径不可用')
    return content => saveFileContent(filePath, content)
  }
  const epoch = getAccountBoundaryEpoch()
  return content => {
    const request = pathSaveQueue.then(() => {
      if (epoch !== getAccountBoundaryEpoch()) return
      return pathFilesApi.saveText(target, content)
    })
    pathSaveQueue = request.then(() => undefined, () => undefined)
    return request
  }
}
async function doAutoSave(save: (content: string) => Promise<unknown>, content: string) {
  try {
    await save(content)
    saveError.value = ''
    rawText.value = content
  } catch (e) {
    saveError.value = '自动保存失败：' + (e instanceof Error ? e.message : '未知错误')
  }
}

// md 的预览/编辑双视图是两套独立 DOM，进出编辑态要把滚动位置对上：md 渲染成 HTML 后跟源码
// 行号没有线性对应关系（标题/段落/代码块各自高度不同），只能按滚动比例（scrollTop / 可滚动
// 距离）估算。
let scrollFrac = 0
let taskCheckboxStates: Map<number, boolean> | null = null

function captureTaskCheckboxStates() {
  const root = mdRoot.value
  if (!root) return null
  return new Map([...root.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-task]')]
    .map(checkbox => [Number(checkbox.dataset.task), checkbox.checked] as const))
}

function restoreTaskCheckboxStates() {
  const root = mdRoot.value
  if (!root || !taskCheckboxStates) return
  for (const checkbox of root.querySelectorAll<HTMLInputElement>('input[type="checkbox"][data-task]')) {
    const checked = taskCheckboxStates.get(Number(checkbox.dataset.task))
    if (checked !== undefined) checkbox.checked = checked
  }
  taskCheckboxStates = null
}

function captureScroll(el: HTMLElement | null) {
  if (!isMarkdownFile.value || !el) return
  const max = el.scrollHeight - el.clientHeight
  scrollFrac = max > 0 ? el.scrollTop / max : 0
}
function applyScroll(el: HTMLElement | null) {
  if (!el || !isMarkdownFile.value) return
  const max = el.scrollHeight - el.clientHeight
  el.scrollTop = max > 0 ? scrollFrac * max : 0
}

function focusMarkdownEditor() {
  cmView.value?.focus()
}

async function startEdit() {
  captureScroll(tvScroll.value)
  taskCheckboxStates = captureTaskCheckboxStates()
  editText.value = rawText.value
  saveError.value = ''
  cmView.value = null
  mdEditorReady.value = false
  const loadSeq = ++cmLoadSeq
  editing.value = true
  await loadCmExtensions('MD', editText.value)
  if (loadSeq !== cmLoadSeq || !editing.value) return
  mdEditorReady.value = true
  await nextTick()
  if (loadSeq === cmLoadSeq && editing.value) focusMarkdownEditor()
}
function cancelEdit() {
  captureScroll(tvScroll.value)
  cmLoadSeq++
  cmView.value = null
  mdEditorReady.value = false
  editing.value = false
  nextTick(() => {
    restoreTaskCheckboxStates()
    applyScroll(tvScroll.value)
  })
}
function onMarkdownSaveKey(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's') return
  event.preventDefault()
  event.stopPropagation()
  if (!event.repeat && !event.isComposing) void saveEdit()
}

async function saveEdit() {
  if (saving.value || !canEditContent.value) return
  saving.value = true
  saveError.value = ''
  try {
    captureScroll(tvScroll.value)
    if (isVirtualDocument.value) {
      await props.saveSource?.(editText.value)
    } else {
      await captureStoredFileSave()(editText.value)
    }
    await processText(editText.value, props.ext)
    cmLoadSeq++
    mdEditorReady.value = false
    cmView.value = null
    editing.value = false
    taskCheckboxStates = null
    await nextTick()
    applyScroll(tvScroll.value)
  } catch (e) {
    saveError.value = '保存失败：' + ((e instanceof Error ? e.message : '') || '未知错误')
  } finally {
    saving.value = false
  }
}

let hljs: any = null   // highlight.js 句柄，动态导入

// ── HTML 转义 ────────────────────────────────────────
function escHtml(s: string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}

// ── SVG 图标 ─────────────────────────────────────────
const ICON_COPY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`
const ICON_CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`

// ── Markdown 渲染（含语法高亮 + 复制按钮）────────────
// 用 `new Marked()` 建一个独立实例，绝不能 `import { marked } from 'marked'` 再 `.use()`——
// 那是全站共享的默认单例，GuguChat 聊天气泡自己也在同一个单例上注册了 code 渲染器
// （纯文字按钮，没有 md-pre/md-copy-icon 这些 class）。两边都调 .use() 会互相覆盖全局配置：
// 谁后调用谁生效，一旦用户此前打开过一次文件预览，这里的渲染器就会全局顶替掉聊天的，之后聊天
// 消息里的代码块复制按钮就会带着这里的 SVG 图标出现——但聊天的 CSS 没给这几个 class 定过尺寸，
// 图标就会没有约束地放大。真实症状：GuguChat 里代码块偶尔冒出一个巨大的图标（devlog 2026-07-10）。
let _tvMarked: any = null   // 常规文档的独立 marked 实例，动态导入
let _tvMarkedPlain: any = null // 大文档使用纯文本代码块实例，避免高亮长内容

async function renderMarkdown(text: string) {
  // 大文档中的大型代码块直接按纯文本显示，避免 highlight.js 在主线程扫描超长内容。
  // 普通 Markdown 仍保留语法高亮；全文内容不会被截断。
  const highlightDocument = text.length <= 512_000
  if (highlightDocument && !hljs) {
    const mod = await import('highlight.js/lib/core')
    hljs = mod.default
  }
  const aliases: Record<string, string> = {
    js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
    ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
    py: 'python', yml: 'yaml', sh: 'bash', shell: 'bash', zsh: 'bash',
    html: 'xml', htm: 'xml', svg: 'xml',
  }
  const languagesInDocument = highlightDocument
    ? new Set(
        [...text.matchAll(/^ {0,3}(?:`{3,}|~{3,})\s*([^\s`~]+)/gm)]
          .map(match => match[1].toLowerCase())
          .filter(language => language !== 'mermaid')
          .map(language => aliases[language] || language),
      )
    : new Set<string>()
  if (highlightDocument) {
    await Promise.all(
      [...languagesInDocument].map(async name => {
        const loader = LANG_LOADERS[name]
        if (!loader) return
        if (!hljs.getLanguage(name)) {
          const mod = await loader()
          hljs.registerLanguage(name, mod.default)
        }
      })
    )
  }

  let renderer = highlightDocument ? _tvMarked : _tvMarkedPlain
  if (!renderer) {
    const { Marked, Renderer } = await import('marked')
    renderer = new Marked({
      renderer: {
        paragraph(token) {
          // 徽标间的单换行视为空格，保留正文和 Markdown 显式换行。
          const badge = (item: import('marked').Token | undefined) =>
            item?.type === 'link' && item.tokens?.length === 1 && item.tokens[0].type === 'image'
          const tokens = token.tokens.map((item, i, row) =>
            item.type === 'br' && item.raw === '\n' && badge(row[i - 1]) && badge(row[i + 1])
              ? { type: 'text' as const, raw: ' ', text: ' ' } : item)
          return Renderer.prototype.paragraph.call(this, { ...token, tokens })
        },
        table(token) {
          const tableHtml = Renderer.prototype.table.call(this, token)
          return `<div class="md-table-wrap">${tableHtml}</div>`
        },
        code({ text, lang }) {
          if (String(lang || '').trim().toLowerCase() === 'mermaid') {
            return `<pre class="md-mermaid-source"><code>${escHtml(text)}</code></pre>`
          }
          if (/^(?:latex|tex)$/i.test(String(lang || '').trim())) {
            const escaped = escHtml(text)
            const math = escHtml(prepareLatexCodeForMath(text))
            return `<div class="md-math-block"><div class="md-math-result">${math}</div><pre class="md-mermaid-source-view md-math-source-view" hidden><code>${escaped}</code></pre></div>`
          }
          const validLang = highlightDocument && text.length <= 32_000 && lang && hljs?.getLanguage(lang) ? lang : null
          const body = validLang
            ? hljs.highlight(text, { language: validLang, ignoreIllegals: true }).value
            : escHtml(text)
          const badge = validLang
            ? `<span class="md-code-lang">${validLang}</span>`
            : ''
          const btn = `<button class="md-copy-btn" title="复制">
            <span class="md-copy-icon">${ICON_COPY}</span>
            <span class="md-check-icon">${ICON_CHECK}</span>
          </button>`
          return `<pre class="md-pre">${badge}${btn}<code>${body}</code></pre>`
        },
      },
      gfm: true,
      breaks: true,
      hooks: {
        processAllTokens(tokens) {
          // 只还原顶层正文之间的空行，列表、表格、代码块等仍由 Markdown 控制间距。
          for (const [i, token] of tokens.entries()) {
            if (token.type !== 'space' || tokens[i - 1]?.type !== 'paragraph' || tokens[i + 1]?.type !== 'paragraph') continue
            const lines = token.raw.replace(/[^\n]/g, '').slice(1)
            if (!lines) continue
            tokens[i] = {
              type: 'html', raw: token.raw, block: true, pre: false,
              text: `<div class="md-blank-lines" aria-hidden="true">${lines}</div>`,
            }
          }
          return tokens
        },
      },
    })
    if (highlightDocument) _tvMarked = renderer
    else _tvMarkedPlain = renderer
  }

  return sanitizeMarkdownPreviewHtml(renderer.parse(normalizeMarkdownMathSource(text)) as string)
}

function renderMermaidBlocks(): Promise<void> {
  return renderMarkdownMermaid(mdRoot.value, createMermaidRenderLabels(t))
}

// ── 任务勾选框可交互：去掉 marked 默认的 disabled、按文档顺序标 data-task（仅 md + 真实文件）──
function makeTasksInteractive(html: string) {
  if (!savable.value) return html
  let i = 0
  return html.replace(/<input\b[^>]*?type="checkbox"[^>]*?>/gi, (tag) =>
    tag.replace(/\sdisabled(="[^"]*")?/i, '').replace(/^<input/i, `<input data-task="${i++}"`)
  )
}

const _TASK_RE = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]/
// 勾第 idx 个任务（文档顺序）：按勾选框的新状态翻转源里对应行 [ ]↔[x]、回存文件；存失败回滚视觉
async function toggleTask(idx: number, cb: HTMLInputElement) {
  const ls = rawText.value.split('\n')
  let n = -1, hit = -1
  for (let li = markdownBodyStartLine; li < ls.length; li++) {
    if (_TASK_RE.test(ls[li]) && ++n === idx) { hit = li; break }
  }
  if (hit < 0) return
  const before = rawText.value
  ls[hit] = ls[hit].replace(/\[[ xX]\]/, cb.checked ? '[x]' : '[ ]')
  rawText.value = ls.join('\n')
  try {
    await captureStoredFileSave()(rawText.value)
  } catch {
    rawText.value = before          // 存失败 → 回滚源 + 视觉
    cb.checked = !cb.checked
  }
}

// ── md 区域点击（事件委托）：任务勾选框/复制按钮/文件库相对链接 ──
async function copyCodeToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch { /* 非安全上下文或权限拒绝时尝试兼容复制 */ }
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.setAttribute('aria-hidden', 'true')
  textarea.style.cssText = 'position:fixed;top:-9999px;left:0;opacity:0'
  document.body.appendChild(textarea)
  try {
    textarea.focus()
    textarea.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

async function onMdClick(e: MouseEvent) {
  const clickTarget = e.target as HTMLElement
  const mathDownloadButton = clickTarget.closest('.md-math-download-btn') as HTMLButtonElement | null
  if (mathDownloadButton) {
    e.preventDefault()
    const formula = mathDownloadButton.closest('.md-math-block')?.querySelector<HTMLElement>('.md-math-result')
      ?? mathDownloadButton.closest('.md-math-copy-wrap')?.querySelector<HTMLElement>('.katex')
    if (!formula) return
    try {
      await downloadMarkdownMathPng(formula)
    } catch (error) {
      showAppError(t(error instanceof Error && error.message === 'png_too_large'
        ? 'mermaidUi.formulaPngTooLarge' : 'mermaidUi.formulaDownloadFailed'))
    }
    return
  }
  const mathSourceButton = clickTarget.closest('.md-math-source-toggle-btn') as HTMLButtonElement | null
  if (mathSourceButton) {
    e.preventDefault()
    toggleMarkdownMathSource(mathSourceButton)
    return
  }
  const mathCopyButton = clickTarget.closest('.md-math-copy-btn') as HTMLButtonElement | null
  if (mathCopyButton) {
    e.preventDefault()
    const source = mathCopyButton.dataset.mathSource || ''
    if (source && await copyCodeToClipboard(source)) {
      const originalIcon = mathCopyButton.innerHTML
      const copiedLabel = mathCopyButton.dataset.copiedLabel || t('chatUi.copied')
      mathCopyButton.textContent = '✓'
      mathCopyButton.title = copiedLabel
      mathCopyButton.setAttribute('aria-label', copiedLabel)
      setTimeout(() => {
        mathCopyButton.innerHTML = originalIcon
        mathCopyButton.title = mathCopyButton.dataset.copyLabel || t('chatUi.copy')
        mathCopyButton.setAttribute('aria-label', mathCopyButton.title)
      }, 1200)
    }
    return
  }
  const cb = (e.target as HTMLElement).closest('input[type="checkbox"][data-task]') as HTMLInputElement | null
  if (cb) { toggleTask(Number(cb.dataset.task), cb); return }   // 不 preventDefault：原生勾选即时显示
  const btn = (e.target as HTMLElement).closest('.md-copy-btn') as HTMLElement | null
  if (btn) {
    const code = btn.closest('.md-pre')?.querySelector('code')?.textContent ?? ''
    if (await copyCodeToClipboard(code)) {
      btn.classList.add('md-copied')
      setTimeout(() => btn.classList.remove('md-copied'), 2000)
    }
    return
  }

  const anchor = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null
  if (!anchor) return
  const href = anchor.getAttribute('href')
  if (!href || !isRelativeFileLink(href)) return
  const nativeOpen = pathFilesApi.openRelativePreview?.(href)
  if (nativeOpen) {
    e.preventDefault()
    try { await nativeOpen }
    catch (error) { showAppError(errorMessage(error)) }
    return
  }
  const fileContext = props.fileContext
  let source = fileContext?.workspaceFile
  if (!source && typeof fileContext?.filePath === 'string' && pathFilesApi.resolveRelative) {
    e.preventDefault()
    source = (await filesApi.location(fileContext.filePath).catch(() => null))?.pathFile
  }
  if (source && pathFilesApi.resolveRelative) {
    e.preventDefault()
    const resolved = await pathFilesApi.resolveRelative(source, [href]).catch(() => [])
    const folder = resolved[0]?.folder
    if (folder) {
      e.preventDefault()
      uiStore.pendingFileTarget = { kind: 'folder', pathFile: { directoryId: source.directoryId, relativePath: folder.relativePath, directoryName: '' } }
      await router.push('/files')
      return
    }
    const file = resolved[0]?.file
    if (!file) return
    const ext = file.name.split('.').pop() || ''
    const target = { directoryId: source.directoryId, relativePath: file.relativePath }
    if (!isPreviewable(ext, null)) { await pathFilesApi.download(target); return }
    previewStore.open({ displayName: file.name, ext, workspaceFile: target }, null, true)
    return
  }
  return
}

// 把一段文本渲染成 mdHtml（首次加载、md 编辑保存后重渲都走这条）。txt/代码类扩展名不在这里
// 处理——它们直接显示 CodeMirror，没有只读渲染，见 isCodeExt。
async function processText(text: string, ext: string, current = () => true) {
  if (/^(md|markdown)$/i.test(ext || '')) {
    const { body, bodyStartLine, entries } = splitYamlFrontmatter(text)
    const frontmatterHtml = entries.length
      ? `<table class="md-frontmatter"><tbody>${entries.map(({ key, value }) => `<tr><th>${escHtml(key)}</th><td>${escHtml(value)}</td></tr>`).join('')}</tbody></table>`
      : ''
    const html = await renderMarkdown(body)
    if (!current()) return
    markdownBodyStartLine = bodyStartLine
    rawText.value = text
    const nextHtml = makeTasksInteractive(`${sanitizeHtml(frontmatterHtml)}${html}`)
    // 外部更新确实替换预览时才释放旧图片，编辑返回则复用相同路径。
    if (mdRoot.value && mdHtml.value !== nextHtml) releaseMdImages()
    mdHtml.value = nextHtml
    await renderMermaidBlocks()
  } else if (current()) {
    rawText.value = text
    mdHtml.value = null
    markdownBodyStartLine = 0
  }
}

// ── md 相对路径图片 → 文件库 blob ─────────────────────────────
// md 文件经 API 读出，`./docs/assets/x.png` 这类相对 src 只能对着页面 URL 解析
// （/files/docs/assets/...），必然裂图。这里复用授权路径解析
// 把相对 src 定位到同库兄弟文件，换成 download 端点的 blob URL。
// 外链（http/https）、协议链接和绝对路径不碰，交给浏览器原行为。
// 编辑往返时保留当前文档仍引用的图片，避免重新挂载后先出现裂图再撑开正文。
const mdImageSources = new Map<string, string>()
let imageEpoch = getAccountBoundaryEpoch()

function releaseMdImages(keep?: Map<string, HTMLImageElement[]>) {
  for (const [path, url] of mdImageSources) {
    if (keep?.has(path)) continue
    if (url.startsWith('blob:')) URL.revokeObjectURL(url)
    mdImageSources.delete(path)
  }
}

async function loadRelativeImages(
  images: Map<string, HTMLImageElement[]>, signal: AbortSignal,
  apply: (images: HTMLImageElement[], blob: Blob, path: string) => void | Promise<void>,
) {
  const context = props.fileContext
  if (!images.size || !context || !pathFilesApi.resolveRelative) return
  const epoch = getAccountBoundaryEpoch()
  const current = () => !signal.aborted && epoch === getAccountBoundaryEpoch()
  let source = context.workspaceFile
  if (!source && context.filePath)
    source = (await filesApi.location(context.filePath).catch(() => null))?.pathFile
  if (!source) return
  const { directoryId } = source
  for (const batch of previewImageBatches(images.keys())) {
    if (!current()) return
    const resolved = await pathFilesApi.resolveRelative(source, batch).catch(() => [])
    if (!current()) return
    await Promise.allSettled(resolved.map(async ({ path, file }) => {
      const targets = images.get(path)
      if (!targets || !file || file.name.lastIndexOf('.') < 1 || !isImageExt(file.name.split('.').pop() || '')) return
      const response = await fetch(pathFilesApi.contentUrl({ directoryId, relativePath: file.relativePath }), {
        credentials: 'include', cache: 'no-cache', redirect: 'error', signal,
      })
      if (!response.ok || !current()) return
      const blob = await response.blob()
      if (current() && blob.type.startsWith('image/')) await apply(targets, blob, path)
    }))
  }
}

function resolveMdRelativeImages(signal: AbortSignal) {
  const root = mdRoot.value
  if (!root) return
  const images = groupRelativeImages(root.querySelectorAll<HTMLImageElement>('img[src]'))
  const epoch = getAccountBoundaryEpoch()
  releaseMdImages(epoch === imageEpoch ? images : undefined)
  imageEpoch = epoch
  for (const [path, url] of mdImageSources) {
    for (const img of images.get(path) ?? []) img.src = url
    images.delete(path)
  }
  return loadRelativeImages(images, signal, async (targets, blob, path) => {
    const svg = blob.type.split(';')[0] === 'image/svg+xml'
    const data = svg ? await previewImageData(blob) : null
    if (signal.aborted || root !== mdRoot.value || epoch !== getAccountBoundaryEpoch()) return
    const url = data ?? URL.createObjectURL(blob)
    mdImageSources.set(path, url)
    for (const img of targets) if (root.contains(img)) img.src = url
  })
}

watch(() => [props.blobUrl, props.ext, props.sourceText, props.fileKey] as const, async ([url, ext, sourceText, fileKey], previous) => {
  const revision = ++loadRevision
  const current = () => revision === loadRevision
  if (!url && sourceText === null) return
  const sameFile = hasLoadedText && fileKey === previous?.[3] && ext === previous?.[1]
  if (!sameFile) {
    pendingScroll = undefined
    htmlScroll = { left: 0, top: 0 }
  }
  const viewport = sameFile ? tvScroll.value ?? cmView.value?.scrollDOM : null
  if (viewport) pendingScroll = { top: viewport.scrollTop, left: viewport.scrollLeft }
  if (!hasLoadedText) {
    const key = _posKey()
    try {
      const top = key ? Number(localStorage.getItem(key)) : 0
      if (top > 0) pendingScroll = { top, left: 0 }
    } catch {}
  }
  const refreshMarkdown = sameFile && isMarkdownFile.value && mdHtml.value !== null
    && imageEpoch === getAccountBoundaryEpoch()
  if (!refreshMarkdown) {
    releaseMdImages()
    loading.value = true
  }
  htmlPreviewLoaded.value = false
  error.value     = null
  try {
    let text: string
    if (sourceText !== null) {
      text = sourceText
    } else {
      const res  = await fetch(url as string)
      const buf  = await res.arrayBuffer()
      text = new TextDecoder('utf-8', { fatal: false }).decode(buf)
    }
    if (!current()) return
    // 文件监听也会回送自己的写入。相同正文保留原节点、滚动位置和勾选状态。
    if (refreshMarkdown) {
      if (text === rawText.value || (saving.value && text === editText.value)) {
        pendingScroll = undefined
        return
      }
    }
    editing.value   = false   // 切换文件/重新加载时退出编辑态，别把上一份文件的编辑框留着
    if (!sameFile) htmlMode.value = 'preview'
    taskCheckboxStates = null
    cmLoadSeq++
    mdEditorReady.value = false
    cmView.value    = null
    saveError.value = ''

    await processText(text, ext, current)
    if (!current()) return
    if (isCodeExt.value || isHtmlFile.value) {
      // 代码类扩展名没有单独的只读渲染，CodeMirror 直接从 editText 显示——加载完就把内容和
      // 对应语言扩展准备好，不用等用户点什么「编辑」
      editText.value = text
      await loadCmExtensions(ext)
    }
  } catch (e) {
    if (current()) error.value = '读取失败：' + (e instanceof Error ? e.message : e)
  } finally {
    if (current()) loading.value = false
  }
  if (!current()) return
  hasLoadedText = !error.value
  await nextTick()
  if (current()) restoreTextScroll(tvScroll.value)
}, { immediate: true })

// 授权仅针对当前预览副本，脚本不能向宿主追加路径或继承上个文件的授权。
const pendingHtmlImages = shallowRef<{ count: number; load: () => Promise<void> }>()
const readingHtmlImages = ref(false)
async function loadHtmlImages() {
  const request = pendingHtmlImages.value
  if (!request || readingHtmlImages.value) return
  readingHtmlImages.value = true
  try {
    const approved = await confirmDialog({
      title: t('viewerUi.localImages'), tone: 'warning', confirmText: t('viewerUi.localImages'),
      message: t('viewerUi.localImagesWarning', { count: request.count }),
    })
    if (approved && request === pendingHtmlImages.value) await request.load()
  } finally { readingHtmlImages.value = false }
}

watch([editText, htmlMode, loading, isHtmlFile, () => props.fileContext], async ([text, mode, busy, html, context], _, onCleanup) => {
  pendingHtmlImages.value = undefined
  htmlPreviewDocument.value = ''
  if (!html || mode !== 'preview' || busy) return
  const controller = new AbortController()
  const epoch = getAccountBoundaryEpoch()
  onCleanup(() => controller.abort())
  const current = () => !controller.signal.aborted && epoch === getAccountBoundaryEpoch()
  const local = (context?.workspaceFile || context?.filePath) ? inspectPreviewImages(text) : undefined
  function render(source: string, staticImages = false) {
    htmlPreviewLoaded.value = false
    htmlFrameVersion.value++
    htmlPreviewDocument.value = createHtmlPreviewDocument(source, htmlScroll, staticImages)
  }
  if (!local) return render(text)
  async function load() {
    if (!current() || !local) return
    let loaded = 0
    await loadRelativeImages(local.images, controller.signal, async (images, blob) => {
      const data = await previewImageData(blob)
      if (!current()) return
      for (const img of images) img.src = data
      loaded++
    })
    if (!current()) return
    if (local.interactive && loaded < local.images.size) showAppError(t('viewerUi.localImagesMissing'))
    if (local.interactive && !loaded) return
    pendingHtmlImages.value = undefined
    if (!loaded) return render(text)
    render(local.doc.documentElement.outerHTML, !local.interactive)
  }
  if (local.interactive) {
    pendingHtmlImages.value = { count: local.images.size, load }
    render(text)
  } else {
    htmlPreviewLoaded.value = false
    await load()
  }
})

watch([htmlMode, loading], async ([mode, isLoading]) => {
  htmlPreviewObserver?.disconnect()
  htmlPreviewObserver = null
  if (mode !== 'preview' || isLoading) return
  htmlPreviewLoaded.value = false
  await nextTick()
  const element = htmlPreview.value
  if (!element) return
  const updateSize = () => {
    const rect = element.getBoundingClientRect()
    htmlPreviewSize.value = { width: rect.width, height: rect.height }
  }
  updateSize()
  htmlPreviewObserver = new ResizeObserver(updateSize)
  htmlPreviewObserver.observe(element)
}, { flush: 'post' })

onMounted(() => {
  window.addEventListener('message', onHtmlScroll)
  // 首次文件加载可能发生在组件挂载前，此时 mdRoot 尚未存在；挂载后补一次 Mermaid 渲染。
  renderMarkdownMath(mdRoot.value, createMathLabels())
  renderMermaidBlocks()
  themeObserver = new MutationObserver(() => renderMermaidBlocks())
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-family'] })

  refreshTableControls()
})

watch(locale, () => renderMermaidBlocks())

// 文件加载期间 .tv-scroll 被 loading 分支暂时移出 DOM；等预览节点真正出现后再渲染图表。
// 相对路径图片的 blob 替换也必须等节点挂载（flush: 'post'）后做，processText 阶段 mdRoot 还是 null。
watch([mdHtml, loading, mdRoot], ([html, isLoading], _, onCleanup) => {
  if (html && !isLoading) {
    renderMarkdownMath(mdRoot.value, createMathLabels())
    renderMermaidBlocks()
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    void resolveMdRelativeImages(controller.signal)
    nextTick(refreshTableControls)
  } else {
    refreshTableControls()
  }
}, { flush: 'post' })

onBeforeUnmount(() => {
  loadRevision++
  window.removeEventListener('message', onHtmlScroll)
  htmlPreviewObserver?.disconnect()
  htmlPreviewObserver = null
  themeObserver?.disconnect()
  themeObserver = null
  tableControls?.dispose()
  cleanupMarkdownMermaid(mdRoot.value)
  releaseMdImages()
})
</script>

<style scoped>
.tv-wrap {
  isolation: isolate;
  position: absolute;
  inset: 0;
  background: var(--surface-card-solid, #fff);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  --tv-font-size: v-bind('props.fontSize + "px"');
}

.tv-scroll {
  flex: 1;
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 0 0 16px;
  will-change: scroll-position;
  user-select: text;            /* 覆盖预览弹窗容器的 user-select:none，让正文可选/复制 */
  -webkit-user-select: text;
}

.tv-html-toolbar {
  gap: var(--space-xs);
  min-height: 42px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  border-bottom: 1px solid var(--content-divider);
  background: var(--surface-raised);
}
.tv-html-tabs { display: flex; align-items: center; gap: var(--space-xs); }
.tv-html-actions { display: flex; align-items: center; gap: var(--space-xs); margin-left: auto; }
.tv-html-history {
  display: grid; place-items: center; padding: 6px;
  border: 0; border-radius: var(--radius-xs);
  background: transparent; color: var(--content-secondary); cursor: pointer;
  transition: background-color var(--motion-hover-control) var(--motion-ease-standard);
}
.tv-html-history:hover:enabled { background: var(--surface-soft-hover); color: var(--content-primary); }
.tv-html-history:disabled { opacity: 0.4; cursor: default; }
.tv-html-tab {
  border: 0;
  border-radius: 6px;
  padding: 6px 11px;
  background: transparent;
  color: var(--content-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.tv-html-tab:hover { background: var(--surface-soft-hover); color: var(--content-primary); }
.tv-html-tab.active { background: var(--action-soft); color: var(--action-primary); font-weight: 600; }
.tv-html-actions :deep(.tv-html-refresh.icon-btn) {
  width: auto;
  height: auto;
  padding: 6px;
  border: 0;
  background: transparent;
}
.tv-html-actions :deep(.tv-html-refresh.icon-btn:hover) {
  background: var(--surface-soft-hover);
  color: var(--content-primary);
}
.tv-html-preview { position: relative; flex: 1; min-height: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; background: #fff; }
.tv-html-frame { display: block; width: 100%; height: 100%; border: 0; background: #fff; }
.tv-html-preview.is-loading .tv-html-frame { opacity: 0; }
.tv-html-loading { position: absolute; inset: 0; z-index: 1; display: flex; align-items: center; justify-content: center; gap: 10px; background: #fff; color: var(--content-secondary); font-size: 13px; }
.tv-html-canvas-fit { position: relative; flex: 0 0 auto; overflow: hidden; }
.tv-html-frame-canvas { position: absolute; top: 0; left: 0; transform-origin: top left; }

/* ── md 编辑模式底部操作条 ── */
.tv-edit-bar {
  flex-shrink: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px;
  padding: 10px 16px; border-top: 1px solid var(--content-divider); background: var(--surface-raised);
}
.tv-edit-error { flex: 1; font-size: 12px; color: var(--status-danger); }
.tv-edit-btn {
  padding: 6px 16px; border-radius: 8px; font-size: 12px; font-weight: 600;
  border: 1px solid var(--border-default); background: var(--surface-card-solid); color: var(--content-secondary);
  cursor: pointer; transition: background-color var(--motion-hover-control) var(--motion-ease-standard), color var(--motion-hover-control) var(--motion-ease-standard);
}
.tv-edit-btn:hover:not(:disabled) { background: var(--surface-soft-hover); color: var(--content-primary); }
.tv-edit-btn:disabled { opacity: 0.5; cursor: default; }
.tv-edit-save {
  border-color: transparent; color: var(--content-on-accent);
  background: var(--action-primary-bg);
}
.tv-edit-save:hover:not(:disabled) { opacity: 1; background: var(--action-primary-bg-hover); }

/* ── 代码文件编辑：CodeMirror（字体/字号走 theme 里的 --tv-font-size，容器负责撑满高度） ── */
.tv-edit-cm-wrap { flex: 1; overflow: hidden; }
/* 编辑器与 Markdown 预览共用 .tv-wrap 的底色，避免半透明主题重复叠色。
   保持 .cm-scroller 和 .cm-content 透明，让位于正文下方的选区仍可见。 */
.tv-edit-cm-wrap :deep(.cm-editor) { height: 100%; background: transparent; color: var(--content-primary); }
.tv-edit-cm-wrap :deep(.cm-content) { color: var(--content-primary); }
/* 行号槽沿用文档底色，使用分隔线和弱化文字区分。 */
.tv-edit-cm-wrap :deep(.cm-gutters) {
  background: transparent;
  border-right: 1px solid var(--content-divider);
  color: var(--content-tertiary);
  /* 行号数字不继承 cm-content 的字体，必须单独指定，否则落在浏览器默认等宽上 */
  font-family: var(--font-family-mono);
}
.tv-editor-loading {
  height: 100%; display: flex; align-items: center; justify-content: center;
  color: var(--content-secondary); font-size: 12px;
}
.tv-edit-cm-wrap :deep(.cm-gutterElement) { color: var(--content-tertiary); }
/* 折叠槽（basicSetup 内置，无法替换扩展，只能样式化）：
   原生是 ⌄/› 两个文本字符，字形不对齐也没法动画。这里把字符隐掉（font-size:0），
   用 CSS mask 渲染与 FlipChevron 完全相同的 SVG 路径，颜色走令牌（mask 只取 alpha，
   填充色由 background-color 提供）；收起态靠同一个向下箭头绕中心 rotate(-90deg)——
   和 FlipChevron 的旋转机制一致。展开/收起态用默认 title（"Fold line"/"Unfold line"）区分。 */
.tv-edit-cm-wrap :deep(.cm-foldGutter span) {
  display: inline-block;
  width: 12px;
  height: 12px;
  font-size: 0;
  vertical-align: middle;
  background-color: var(--content-tertiary);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Cpath d='M2 3.5l3 3 3-3' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E") center / 10px 10px no-repeat;
  -webkit-mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 10'%3E%3Cpath d='M2 3.5l3 3 3-3' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round'/%3E%3C/svg%3E") center / 10px 10px no-repeat;
  cursor: pointer;
  transition:
    background-color var(--motion-hover-control) var(--motion-ease-standard),
    transform var(--motion-hover-control) var(--motion-ease-standard);
}
.tv-edit-cm-wrap :deep(.cm-foldGutter span:hover) { background-color: var(--action-primary); }
.tv-edit-cm-wrap :deep(.cm-foldGutter span[title='Unfold line']) { transform: rotate(-90deg); }
/* 折叠占位符：默认写死白底 #eee + 灰边，暗色下是突兀的白块。改令牌软底 + 虚线边。 */
.tv-edit-cm-wrap :deep(.cm-foldPlaceholder) {
  background: var(--surface-soft);
  border: 1px dashed var(--content-outline);
  color: var(--content-tertiary);
  border-radius: 6px;
  margin: 0 6px;
  padding: 0 8px;
  font-size: 11px;
  cursor: pointer;
}
/* CodeMirror 的活动行会单独给左侧行号加 cm-activeLineGutter，覆盖默认亮色主题。 */
.tv-edit-cm-wrap :deep(.cm-activeLine) {
  background: color-mix(in srgb, var(--action-primary) 5%, transparent);
}
.tv-edit-cm-wrap :deep(.cm-activeLineGutter) {
  background: var(--selection-bg);
  color: var(--content-primary);
}
/* 主副选区共用底色；暗色模式降低铺色强度，保留与当前行的区分。 */
:global(:root[data-theme='dark'] .tv-edit-cm-wrap) {
  --tv-editor-selection-bg: color-mix(in srgb, var(--selection-text-bg) 52%, transparent);
  --tv-editor-match-opacity: 13%;
  --tv-editor-main-match-opacity: 23%;
}
.tv-edit-cm-wrap :deep(.cm-selectionBackground),
.tv-edit-cm-wrap :deep(.cm-focused .cm-selectionBackground) {
  background: var(--tv-editor-selection-bg, var(--selection-text-bg)) !important;
}
/* 光标：CM 的明暗判定是 darkTheme 开关（我们没开，它默认亮色主题），
   亮色默认是黑边框光标，暗色模式下直接隐形，必须显式覆盖成正文色。 */
.tv-edit-cm-wrap :deep(.cm-cursor),
.tv-edit-cm-wrap :deep(.cm-dropCursor) {
  border-left-color: var(--content-primary);
}
.tv-edit-cm-wrap :deep(.cm-content) { caret-color: var(--input-caret-color); }
.tv-edit-cm-wrap :deep(.cm-content ::selection) {
  /* CM 的 drawSelection 已经自绘选区底色；原生 ::selection 若再画一遍会双层叠加，
     深浅不一致且文字抗锯齿随底色变化（观感上忽粗忽细）。这里置为透明，只留 CM 自绘层。 */
  background: transparent;
}
.tv-md ::selection {
  background: var(--selection-text-bg);
  color: var(--content-primary);
}
/* 选中一个词后其它相同词的匹配高亮（basicSetup 的 highlightSelectionMatches）：
   默认写死半透明绿 #99ff7780，与主题无关、暗色下跟选区色混在一起难以分辨。
   主匹配略浓、其余匹配略淡，都从主色派生以区分于普通选区。 */
.tv-edit-cm-wrap :deep(.cm-selectionMatch) {
  background: color-mix(in srgb, var(--action-primary) var(--tv-editor-match-opacity, 22%), transparent);
}
.tv-edit-cm-wrap :deep(.cm-selectionMatch-main) {
  background: color-mix(in srgb, var(--action-primary) var(--tv-editor-main-match-opacity, 45%), transparent);
}
/* CodeMirror 的 classHighlighter 使用稳定的 tok-* 类名，颜色贴近 VS Code Light。 */
.tv-edit-cm-wrap :deep(.tok-heading),
.tv-edit-cm-wrap :deep(.tok-heading1),
.tv-edit-cm-wrap :deep(.tok-heading2),
.tv-edit-cm-wrap :deep(.tok-heading3),
.tv-edit-cm-wrap :deep(.tok-heading4),
.tv-edit-cm-wrap :deep(.tok-heading5),
.tv-edit-cm-wrap :deep(.tok-heading6) { color: #6f62c4; font-weight: 700; }
.tv-edit-cm-wrap :deep(.tok-strong) { color: #8b5fc7; font-weight: 700; }
.tv-edit-cm-wrap :deep(.tok-emphasis) { color: #a56bb3; font-style: italic; }
/* 代码 token 与 GuguChat / MarkdownView 共用同一套配色。 */
.tv-edit-cm-wrap :deep(.tok-keyword),
.tv-edit-cm-wrap :deep(.tok-atom) { color: #7b5cf0; font-weight: 600; }
.tv-edit-cm-wrap :deep(.tok-string),
.tv-edit-cm-wrap :deep(.tok-string2) { color: #2d7a4f; }
.tv-edit-cm-wrap :deep(.tok-comment),
.tv-edit-cm-wrap :deep(.tok-quote),
.tv-edit-cm-wrap :deep(.tok-meta) { color: #9a9a9a; font-style: italic; }
.tv-edit-cm-wrap :deep(.tok-number),
.tv-edit-cm-wrap :deep(.tok-labelName),
.tv-edit-cm-wrap :deep(.tok-propertyName) { color: #b07858; }
.tv-edit-cm-wrap :deep(.tok-function),
.tv-edit-cm-wrap :deep(.tok-name),
.tv-edit-cm-wrap :deep(.tok-typeName),
.tv-edit-cm-wrap :deep(.tok-className) { color: #4a7fb5; font-weight: 600; }
.tv-edit-cm-wrap :deep(.tok-variableName),
.tv-edit-cm-wrap :deep(.tok-link),
.tv-edit-cm-wrap :deep(.tok-url) { color: #5a9e88; }

/* ── Markdown 渲染 ── */
.tv-md {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 32px 48px;
  max-width: 956px;
  margin: 0 auto;
  overflow-wrap: anywhere;
  color: var(--content-primary, #24292f);
  font-size: var(--tv-font-size);
  line-height: 1.75;
  font-family: var(--font-family-sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
}

.tv-md :deep(h1),
.tv-md :deep(h2),
.tv-md :deep(h3),
.tv-md :deep(h4) {
  font-weight: 600;
  margin: 1.5em 0 0.5em;
  line-height: 1.3;
  color: var(--content-primary, #1a1c24);
}
.tv-md :deep(h1) { font-size: 1.8em; border-bottom: 1px solid color-mix(in srgb, var(--content-primary) 20%, transparent); padding-bottom: 0.3em; }
.tv-md :deep(h2) { font-size: 1.4em; border-bottom: 1px solid color-mix(in srgb, var(--content-primary) 20%, transparent); padding-bottom: 0.25em; }
.tv-md :deep(h3) { font-size: 1.15em; }

.tv-md :deep(p)  { margin: 0.8em 0; }
.tv-md :deep(.md-blank-lines) { white-space: pre; }
.tv-md :deep(p:has(+ .md-blank-lines)) { margin-bottom: 0; }
.tv-md :deep(.md-blank-lines + p) { margin-top: 0; }
/* 代码块容器 */
.tv-md :deep(.md-pre) {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  background: var(--surface-panel, #f0f1f6);
  border-radius: 10px;
  margin: 1em 0;
  overflow: hidden;
}
.tv-md :deep(.md-pre code) {
  display: block;
  box-sizing: border-box;
  min-width: 0;
  padding: 14px 20px 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  background: none;
  color: var(--content-primary, #383a42);
  font-family: var(--font-family-mono);
  font-size: 1em;
  line-height: 1.65;
}

.tv-md :deep(.md-mermaid) {
  width: 100%; box-sizing: border-box; margin: 1em 0; padding: 12px;
  overflow-x: auto; border: 1px solid var(--border-default, rgba(42,35,49,.12));
  border-radius: 10px; background: var(--surface-card-solid, #fff); user-select: none;
}
.tv-md :deep(.md-mermaid svg) { display: block; max-width: 100%; height: auto; margin: 0 auto; }
.tv-md :deep(.md-mermaid) { position: relative; cursor: default; touch-action: none; }
.tv-md :deep(.md-mermaid-dragging) { cursor: grabbing; }
.tv-md :deep(.md-mermaid-error) {
  white-space: pre-wrap; color: var(--text-secondary, #67647a);
  font-family: var(--font-family-mono, monospace);
}

/* 语言标签 */
.tv-md :deep(.md-code-lang) {
  position: absolute;
  top: 10px;
  left: 14px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--content-tertiary);
  font-family: var(--font-family-mono);
  pointer-events: none;
  user-select: none;
}
/* 有语言标签时代码区域下移 */
.tv-md :deep(.md-pre:has(.md-code-lang) code) {
  padding-top: 30px;
}

/* 复制按钮 */
.tv-md :deep(.md-copy-btn) {
  position: absolute;
  top: 8px;
  right: 10px;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--content-tertiary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 5px;
  transition: background var(--motion-hover-control) var(--motion-ease-standard), color var(--motion-hover-control) var(--motion-ease-standard);
  opacity: 0;
}
.tv-md :deep(.md-pre:hover .md-copy-btn) { opacity: 1; }
.tv-md :deep(.md-copy-btn:hover) {
  background: var(--surface-soft-hover);
  color: var(--content-primary);
}
.tv-md :deep(.md-copy-btn svg) { width: 14px; height: 14px; }
.tv-md :deep(.md-check-icon) { display: none; }
.tv-md :deep(.md-copy-icon) { display: flex; }
.tv-md :deep(.md-copy-btn.md-copied) { color: var(--status-success); }
.tv-md :deep(.md-copy-btn.md-copied .md-copy-icon) { display: none; }
.tv-md :deep(.md-copy-btn.md-copied .md-check-icon) { display: flex; }

/* highlight.js 配色（代码块内） */
.tv-md :deep(.hljs-comment),
.tv-md :deep(.hljs-quote)          { color: #a0a1a7; font-style: italic; }
.tv-md :deep(.hljs-keyword),
.tv-md :deep(.hljs-selector-tag),
.tv-md :deep(.hljs-built_in),
.tv-md :deep(.hljs-name),
.tv-md :deep(.hljs-tag)            { color: #a626a4; }
.tv-md :deep(.hljs-string),
.tv-md :deep(.hljs-title),
.tv-md :deep(.hljs-attribute),
.tv-md :deep(.hljs-literal),
.tv-md :deep(.hljs-type),
.tv-md :deep(.hljs-addition)       { color: #50a14f; }
.tv-md :deep(.hljs-number),
.tv-md :deep(.hljs-regexp),
.tv-md :deep(.hljs-variable),
.tv-md :deep(.hljs-symbol),
.tv-md :deep(.hljs-deletion)       { color: #e45649; }
.tv-md :deep(.hljs-link),
.tv-md :deep(.hljs-title.class_),
.tv-md :deep(.hljs-class .hljs-title) { color: #c18401; }
.tv-md :deep(.hljs-emphasis)       { font-style: italic; }
.tv-md :deep(.hljs-strong)         { font-weight: bold; }

/* task list */
/* marked 18 不输出 task-list-item/contains-task-list class，故用 :has 识别任务项；复选框独立定位，正文维持正常文本流。 */
.tv-md :deep(li:has(> input[type="checkbox"])) {
  list-style: none;
  position: relative;
  padding-left: calc(var(--control-checkbox-size) + var(--space-sm));
}
.tv-md :deep(li:has(> input[type="checkbox"]) > input[type="checkbox"]) {
  position: absolute;
  left: 0;
  top: 0.35em;
  margin: 0;
}
/* 外观（边框/选中态/勾）已收进全局 input[type="checkbox"] 样式（src/assets/styles/global.css），
   这里只留 markdown 场景特有的布局/交互覆盖：跟文字对齐、非任务勾选框禁用手型。 */
.tv-md :deep(input[type="checkbox"]) {
  cursor: default;
}
.tv-md :deep(li:has(> input[type="checkbox"]) > code) { white-space: nowrap; }
/* 可交互勾选框（md + 真实文件）：手型 + hover 提示可点 */
.tv-md :deep(input[type="checkbox"][data-task]) { cursor: pointer; }

.tv-md :deep(blockquote) {
  margin: 1em 0;
  padding: 0 1em;
  border-left: 3px solid var(--action-outline);
  color: var(--content-secondary);
}

.tv-md :deep(ul),
.tv-md :deep(ol) { padding-left: 1.8em; margin: 0.5em 0; }
.tv-md :deep(li) { margin: 0.25em 0; }

.tv-md :deep(table) {
  border-collapse: collapse;
  table-layout: auto;
  width: max-content;
  min-width: 100%;
  margin: 0;
  font-size: 1.077em;
}
.tv-md :deep(.md-table-wrap) {
  max-width: 100%;
  overflow-x: auto;
  margin: 1em 0;
  -webkit-overflow-scrolling: touch;
}
.tv-md :deep(.md-table-wrap > table > thead > tr > th) { position: static; }
.tv-md :deep(table.md-frontmatter) { margin: 0 0 1.25em; }
.tv-md :deep(th),
.tv-md :deep(td) {
  min-width: 6em;
  max-width: 28em;
  overflow-wrap: anywhere;
  padding: 8px 14px;
  border: 1px solid var(--border-document-table);
  text-align: left;
}
.tv-md :deep(th) { background: var(--surface-soft); font-weight: 600; }
.tv-md :deep(table.md-frontmatter th) { white-space: nowrap; }
.tv-md :deep(table.md-frontmatter td) { white-space: pre-wrap; overflow-wrap: anywhere; }
/* 表格行横跨较大区域，hover 染色比按钮等小控件更轻。 */
.tv-md :deep(tr:hover td) {
  background: color-mix(in srgb, var(--surface-soft-hover) 50%, transparent);
}

.tv-md :deep(hr) {
  /* Markdown 内容分割线统一使用内容分割 token，避免复用玻璃外框色。 */
  border: none;
  border-top: 1px solid var(--content-divider);
  margin: 1.5em 0;
}

.tv-md :deep(img) { max-width: 100%; border-radius: 6px; }

/* ── 状态 ── */
.tv-status {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--content-secondary);
  font-size: 13px;
}
.tv-error { color: var(--status-danger); }
.tv-spinner {
  width: 24px; height: 24px; border-radius: 50%;
  border: 2px solid var(--action-soft);
  border-top-color: var(--action-primary);
  border-top-color: color-mix(in srgb, var(--action-primary) 70%, transparent);
  animation: tv-spin 0.7s linear infinite;
}
@keyframes tv-spin { to { transform: rotate(360deg); } }
</style>
