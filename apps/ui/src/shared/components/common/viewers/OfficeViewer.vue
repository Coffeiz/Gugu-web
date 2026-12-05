<template>
  <div ref="root" class="office-selection-root" :class="{ 'office-text-selectable': textSelectable }">
    <component
      :is="previewComponent"
      v-if="previewComponent"
      :blob-url="props.blobUrl"
      :ext="props.ext"
      :file-path="props.filePath"
      :file-version="props.fileVersion"
      v-bind="previewComponent === SpreadsheetPreview ? { contentRevision } : {}"
      @content-size="emitContentSize"
      @csv-render-failed="emitCsvRenderFailed"
    />
    <div v-else class="office-viewer-root">
      <div class="office-notice" role="note">{{ t('files.legacyOfficeHint') }}</div>
    </div>
    <SelectionToolbar v-if="selectionEnabled" :read="readOfficeSelection" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import SelectionToolbar from '../selection/SelectionToolbar.vue'
import { readRenderedSelection } from '../selection/selectionDraft'
import { filesApi } from '@/services/api'
import { usePathFileAccess } from '@/services/pathFileAccess'
import DocxPreview from './office/DocxOfficePreview.vue'
import SpreadsheetPreview from './office/SpreadsheetOfficePreview.vue'
import PptxPreview from './office/PptxOfficePreview.vue'

const pathFilesApi = usePathFileAccess()
const props = defineProps<{
  blobUrl?: string
  ext: string
  filePath?: string
  fileVersion?: number
  contentRevision?: number
  workspaceFile?: Parameters<typeof pathFilesApi.reference>[0]
}>()
const root = ref<HTMLElement | null>(null)
const textSelectable = computed(() => ['docx', 'xlsx'].includes(props.ext.toLowerCase()))
const selectionEnabled = computed(() => textSelectable.value && Boolean(props.workspaceFile || props.filePath))

function readOfficeSelection() {
  const surface = root.value?.querySelector<HTMLElement>('.office-content-surface') ?? null
  const snapshot = readRenderedSelection(surface)
  if (!snapshot || !surface) return null
  const selection = window.getSelection()!
  const range = selection.getRangeAt(0)
  const element = (node: Node) => node instanceof Element ? node : node.parentElement
  const start = element(range.startContainer)
  const end = element(range.endContainer)
  const { workspaceFile, filePath, fileVersion } = props
  const filename = workspaceFile?.relativePath ?? filePath
  if (!filename) return null
  let location = filename
  if (props.ext.toLowerCase() === 'xlsx') {
    const first = start?.closest<HTMLElement>('[data-office-cell]')?.dataset.officeCell
    const last = end?.closest<HTMLElement>('[data-office-cell]')?.dataset.officeCell
    if (!first || !last) return null
    const cells = first === last ? first : `${first}:${last}`
    location += ` · ${surface.dataset.officeSheet ?? ''}!${cells}`
  } else {
    const pages = [...surface.querySelectorAll('.docx-wrapper > section')]
    const first = pages.findIndex(page => start && page.contains(start))
    const last = pages.findIndex(page => end && page.contains(end))
    if (first !== -1 && last !== -1) location += ` · ${first === last ? first + 1 : `${first + 1}–${last + 1}`}`
  }
  return { ...snapshot, location, version: fileVersion, resolve: async () => {
    const target = workspaceFile ?? (filePath ? (await filesApi.location(filePath)).pathFile : undefined)
    if (!target) throw new Error(t('mindUi.referenceMissing'))
    return pathFilesApi.reference(target)
  } }
}
const emit = defineEmits<{
  (e: 'content-size', width: number, height: number): void
  (e: 'csv-render-failed'): void
}>()
const { t } = useI18n()

const previewComponent = computed(() => {
  const ext = props.ext.toLowerCase()
  if (ext === 'docx') return DocxPreview
  if (['csv', 'xls', 'xlsx'].includes(ext)) return SpreadsheetPreview
  if (ext === 'pptx') return PptxPreview
  return null
})

function emitContentSize(width: number, height: number) {
  emit('content-size', width, height)
}
function emitCsvRenderFailed() {
  emit('csv-render-failed')
}
</script>

<style scoped>
.office-selection-root { display: contents; }
.office-text-selectable :deep(.office-content-surface) {
  user-select: text;
  -webkit-user-select: text;
}
.office-viewer-root {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}
.office-notice {
  padding: 11px 14px;
  border-top: 1px solid var(--panel-glass-border);
  color: var(--content-secondary);
  font-size: 12px;
}
</style>
