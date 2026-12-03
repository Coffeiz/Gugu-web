<template>
  <div class="pv-wrap">
    <ViewerToolbar v-if="pageCount && !passwordProtected"
      :ariaLabel="t('viewerUi.pdfPreview')" :page="page - 1" :page-count="pageCount" :zoom-percent="zoom * 100"
      :previous-page-label="t('viewerUi.previousPage')" :next-page-label="t('viewerUi.nextPage')"
      :page-jump-label="t('viewerUi.pageJump')" :zoom-out-label="t('viewerUi.zoomOut')"
      :reset-zoom-label="t('viewerUi.resetZoom')" :zoom-in-label="t('viewerUi.zoomIn')"
      @previous-page="goToPage(page - 2)" @next-page="goToPage(page)" @go-to-page="goToPage"
      @zoom-out="changeZoom(-0.1)" @zoom-in="changeZoom(0.1)" @reset-zoom="fitWidth" />
    <iframe v-if="passwordProtected && blobUrl" class="pv-viewport pv-password-frame"
      :src="blobUrl + '#view=FitH'" :title="t('viewerUi.pdfPreview')" />
    <div v-show="!passwordProtected" ref="viewport" class="pv-viewport" :aria-label="t('viewerUi.pdfPreview')">
      <div class="pdfViewer"></div>
    </div>
    <div v-if="error" class="pv-status" role="alert">{{ t('files.officeRenderFailed') }}</div>
    <div v-else-if="!pageCount && !passwordProtected" class="pv-status" role="status">{{ t('viewerUi.loading') }}</div>
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { PDFDocumentLoadingTask } from 'pdfjs-dist'
import type { PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import ViewerToolbar from './ViewerToolbar.vue'

const props = defineProps({ blobUrl: { type: String, default: null } })
const { t } = useI18n()
const viewport = ref<HTMLDivElement | null>(null)
const page = ref(1)
const pageCount = ref(0)
const zoom = ref(1)
const error = ref(false)
const passwordProtected = ref(false)
const lifetime = new AbortController()
let generation = 0
let viewer: PDFViewer | undefined
let displayed: PDFDocumentLoadingTask | undefined
let incoming: PDFDocumentLoadingTask | undefined
let restore: (() => void) | undefined

async function init() {
  const pdf = await import('pdfjs-dist')
  const [{ PDFViewer, EventBus, PDFLinkService }, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist/web/pdf_viewer.mjs'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    import('pdfjs-dist/web/pdf_viewer.css'),
  ])
  pdf.GlobalWorkerOptions.workerSrc ||= workerUrl
  const container = viewport.value
  if (!container || lifetime.signal.aborted) return
  const eventBus = new EventBus()
  const links = new PDFLinkService({ eventBus })
  const pdfViewer = new PDFViewer({ container, eventBus, linkService: links, annotationMode: pdf.AnnotationMode.ENABLE,
    abortSignal: lifetime.signal } as ConstructorParameters<typeof PDFViewer>[0])
  links.setViewer(pdfViewer)
  eventBus.on('pagesinit', () => restore?.())
  eventBus.on('pagechanging', () => { page.value = pdfViewer.currentPageNumber })
  eventBus.on('scalechanging', () => { zoom.value = pdfViewer.currentScale })
  viewer = pdfViewer
  return { pdf, links, pdfViewer }
}
let runtime: ReturnType<typeof init> | undefined

async function load() {
  const url = props.blobUrl
  if (!url) return
  const request = ++generation
  error.value = false
  void incoming?.destroy().catch(() => {})
  incoming = undefined
  try {
    const result = await (runtime ??= init())
    if (!result || request !== generation) return
    const { pdf, links, pdfViewer } = result
    const task = pdf.getDocument({ url, enableXfa: false })
    // 原生 PDF 查看器仍负责密码输入。没有密码的文档由 PDF.js 管理滚动位置。
    task.onPassword = () => {
      if (request !== generation) return
      passwordProtected.value = true
      incoming = undefined
      void task.destroy().catch(() => {})
    }
    incoming = task
    const doc = await task.promise
    if (request !== generation) return
    passwordProtected.value = false
    // PDF.js 以当前页和页内偏移作为刷新锚点，缩短的文件会夹到最后一页。
    const pageNumber = Math.max(1, pdfViewer.currentPageNumber)
    const scale = pdfViewer.currentScaleValue || 'page-width'
    const previousPage = pdfViewer.getPageView(pageNumber - 1)?.div
    const root = viewport.value!
    const offset = displayed && previousPage
      ? { top: root.scrollTop - previousPage.offsetTop, left: root.scrollLeft }
      : null
    const previous = displayed
    incoming = undefined
    displayed = task
    restore = () => {
      restore = undefined
      pageCount.value = doc.numPages
      pdfViewer.currentScaleValue = scale
      page.value = pdfViewer.currentPageNumber
      if (!offset) return
      const destination = Math.min(pageNumber, doc.numPages)
      pdfViewer.currentPageNumber = destination
      const target = pdfViewer.getPageView(destination - 1)?.div
      if (target) root.scrollTop = Math.max(0, target.offsetTop + offset.top)
      root.scrollLeft = offset.left
    }
    links.setDocument(doc)
    pdfViewer.setDocument(doc)
    void previous?.destroy().catch(() => {})
  } catch {
    if (request !== generation) return
    void incoming?.destroy().catch(() => {})
    incoming = undefined
    if (!passwordProtected.value) error.value = true
  }
}

function goToPage(index: number) {
  if (viewer && index >= 0 && index < pageCount.value) viewer.currentPageNumber = index + 1
}
function fitWidth() { if (viewer) viewer.currentScaleValue = 'page-width' }
function changeZoom(delta: number) {
  if (viewer) viewer.currentScale = Math.max(0.25, Math.min(4, viewer.currentScale + delta))
}

watch(() => props.blobUrl, () => { void load() })
onMounted(() => { void load() })
onBeforeUnmount(() => {
  generation++
  lifetime.abort()
  restore = undefined
  viewer?.setDocument(null)
  void incoming?.destroy().catch(() => {})
  void displayed?.destroy().catch(() => {})
})
</script>

<style scoped>
.pv-wrap { position: absolute; inset: 0; background: var(--surface-card-solid); }
.pv-viewport { position: absolute; inset: 0; overflow: auto; }
.pv-password-frame { width: 100%; height: 100%; border: 0; }
.pv-status {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--content-secondary);
  pointer-events: none;
}
</style>
