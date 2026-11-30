<template>
  <div class="ntp-layout">
    <MindToolbar class="ntp-toolbar" />
    <!-- 栏 1：按日期分组的便签列表（竖列）。数据走 useMindStore 的 timeline（filterQ 已在
         store 内生效），与现行 NotesView 共享同一份数据源与筛选状态。 -->
    <section class="ntp-list">
      <div class="ntp-list-surface glass-card">
        <DateIndex
          v-if="dateIndexGroups.length"
          class="ntp-date-index"
          :groups="dateIndexGroups"
          :center-frac="dateIndexCenter"
          @scrub="onDateScrub"
          @snap="onDateSnap"
        />
        <div ref="listRef" class="ntp-list-scroll scroll-surface--hidden" :class="{ 'empty-state-viewport': !initialLoading && !store.timeline.length }" @scroll="onListScroll">
          <SkeletonGate v-if="initialLoading">
            <PageSkeleton class="ntp-loading-skeleton" variant="list" :count="5" />
          </SkeletonGate>
          <template v-else>
            <template v-for="group in store.timeline" :key="group.date">
              <div class="ntp-day-label" :data-date="group.date">
                <span>{{ dayLabel(group.date) }}</span>
                <span class="n">{{ t('mindThreePane.count', { count: group.items.length }) }}</span>
              </div>
              <div
                v-for="note in group.items"
                :key="note.id"
                class="ntp-item app-hover-actions"
                :class="[notePaletteOption(note.color) ? 'tint-palette' : '', { selected: note.id === selectedId }]"
                :style="{ '--note-palette-accent': notePaletteAccent(note.color) }"
                role="button"
                tabindex="0"
                :data-note-id="note.id"
                @click="selectNote(note.id)"
                @keydown.enter.self.prevent="selectNote(note.id)"
              >
                <div class="ni-head app-hover-action-content">
                  <span class="ni-time">{{ timeHM(note) }}</span>
                  <span v-if="titleOf(note)" class="ni-title">{{ titleOf(note) }}</span>
                </div>
                <div class="ni-preview app-hover-action-content" :class="{ 'no-title': !titleOf(note) }">{{ previewOf(note) }}</div>
                <div class="ni-foot">
                  <!-- 颜色球：显示当前颜色，点击向右展开抽屉选择（含默认纸色）；选完球即新色 -->
                  <span class="color-dot-wrap">
                    <button
                      class="ni-dot-btn"
                      :class="[note.color ? '' : 'none', { open: openColorFor === note.id }]"
                      :title="note.color ? t(`mindUi.colors.${notePaletteOption(note.color)?.key}`) : t('mindUi.defaultColor')"
                      :style="{ background: notePaletteOption(note.color)?.background }"
                      @click.stop="toggleColorPicker(note.id)"
                    ></button>
                    <span class="color-drawer" :class="{ open: openColorFor === note.id }" @click.stop>
                      <!-- 抽屉只列「可选的其他颜色」：当前色就在球上不重复出现；无色时球即默认，默认项也不进抽屉 -->
                      <button
                        v-if="note.color"
                        class="pop-dot none"
                        :title="t('mindUi.defaultColor')"
                        @click="pickColor(note, null)"
                      ></button>
                      <button
                        v-for="option in NOTE_COLOR_OPTIONS.filter(option => option.color !== note.color)" :key="option.key"
                        class="pop-dot" :style="{ background: option.background }"
                        :title="t(`mindUi.colors.${option.key}`)"
                        @click="pickColor(note, option.color)"
                      ></button>
                    </span>
                  </span>
                  <span v-if="taskCount(note)" class="ni-task">
                    <PhCheckSquare :size="13" weight="bold" />
                    {{ taskCount(note) }}
                  </span>
                </div>
                <ActionButton type="button" variant="danger" fit class="ni-delete app-hover-action"
                  :aria-label="t('mindUi.delete')" :title="t('mindUi.delete')" @click.stop="onDelete(note)">
                  <PhTrash :size="13" weight="bold" />
                </ActionButton>
              </div>
            </template>
            <FirstUseEmptyState v-if="!store.timeline.length" class="ntp-empty-state"
              :title="store.filterQ.trim() ? t('mindThreePane.noMatches') : t('mindThreePane.emptyTitle')"
              :description="store.filterQ.trim() ? t('mindThreePane.noMatchesHint') : t('mindThreePane.emptyHint')">
              <template #icon><PhNotePencil :size="22" weight="regular" /></template>
            </FirstUseEmptyState>
            <div v-if="store.loadingMore" class="ntp-state ntp-loading ntp-loading-more" role="status" aria-live="polite" aria-busy="true">
              <span class="ntp-spinner" aria-hidden="true"></span>
              <span>{{ t('mindThreePane.loadingMore') }}</span>
            </div>
          </template>
        </div>
        <!-- 新建先进入本地草稿；完成编辑后才创建服务端记录 -->
        <ActionButton variant="secondary" fit class="ntp-new" @click="createNew">
          <PhPlus :size="14" weight="bold" />
          {{ t('mindThreePane.new') }}
        </ActionButton>
      </div>
    </section>

    <!-- 栏 2+3：阅读窗格与信息栏合并为同一块玻璃面板，中间只用内容色细分隔线 -->
    <section
      class="ntp-detail glass-card"
      :class="[notePaletteOption(selected?.color) ? 'tint-palette' : '', { empty: !selected && !initialLoading }]"
      :style="{ '--note-palette-accent': notePaletteAccent(selected?.color) }"
    >
      <SkeletonGate v-if="!selected && initialLoading">
        <NoteDetailSkeleton />
      </SkeletonGate>
      <div v-else ref="readingRef" class="ntp-reading" :class="{ editing }">
        <template v-if="selected">
          <template v-if="!editing">
            <!-- 标题行（引用 chip 并排）+ 固定分割线：间距与编辑态标题 h1 的
                 padding/margin 完全同值，两种模式标题→分割线→正文的节奏一致 -->
            <div v-if="selectedTitle || nodeRef" class="rp-title-row">
              <h1 v-if="selectedTitle" class="rp-title">
                <button type="button" class="rp-title-button" @click="startEdit('title')">{{ selectedTitle }}</button>
              </h1>
              <button v-if="nodeRef" type="button" class="mind-ref ntp-ref-chip" :title="refTypeLabel(nodeRef.type)" @click="openNodeRef(nodeRef)">
                <ReferenceTypeIcon :type="nodeRef.type" :size="12" class="mind-ref-icon" />
                <span class="mind-ref-label">{{ nodeRef.label }}</span>
              </button>
            </div>
            <div v-if="selectedTitle || nodeRef" class="rp-divider"></div>
            <!-- 只读正文复用 NoteCard 同一套 mdToPreviewHtml + 全局 .md-preview 样式：
                 待办勾选、引用 chip、代码块、引用块的行为和主题适配免费拿到 -->
            <div class="rp-body-wrap scroll-surface scroll-surface--editor" @click="onBodyClick" @dragover="onReadingFileDragOver" @drop="onReadingFileDrop">
              <SelectionToolbar v-if="selectedBody && selected.id > 0" :read="readPreviewSelection" />
              <article v-if="selectedBody" ref="previewBody" class="rp-body md-preview" v-mind-preview="previewHtml"></article>
              <div v-else class="rp-empty-note">
                {{ selectedTitle ? t('mindThreePane.titleOnly') : t('mindThreePane.emptyNote') }}
              </div>
            </div>
            <!-- 底部操作区：与编辑态 Done/Cancel 同一位置；删除带文字，四个按钮统一形态 -->
            <div class="rp-foot app-card-actions">
              <ActionButton variant="secondary" fit class="rp-foot-action" @click="startEdit()">
                <PhPencilSimple :size="14" weight="bold" />
                {{ t('mindUi.edit') }}
              </ActionButton>
              <ActionButton variant="danger" fit class="rp-foot-action" @click="onDelete(selected)">
                <PhTrash :size="14" weight="bold" />
                {{ t('mindUi.delete') }}
              </ActionButton>
            </div>
          </template>
          <!-- 编辑态：标题独占输入位（无标题便签也有地方写标题，且永久保留标题位），
               正文进 NoteEditor；完成时 combineTitleBody 拼回 contentMd，与卡片编辑同一约定 -->
          <template v-else>
            <div class="rp-title-row">
              <textarea
                ref="titleInputRef"
                v-model="editTitle"
                class="rp-title-input"
                rows="1"
                :aria-label="t('mind.titleOptional')"
                :placeholder="t('mind.titleOptional')"
                @input="resizeTitleInput"
                @keydown.enter.prevent
              ></textarea>
            </div>
            <div class="rp-divider"></div>
            <NoteEditor :selection-source="selected.id > 0 ? { id: selected.id, label: selectedTitle || t('mindThreePane.titleOnly'), revision: selected.updatedAt, version: selected.version } : undefined" ref="noteEditorRef" v-model="editMd" :autofocus="!focusEditTitle" :expand-drawers="!compactNoteToolbar" pane-toolbar class="rp-editor" @submit="finishEdit">
              <template #foot-actions>
                <ActionButton variant="primary" fit class="rp-foot-action" @click="finishEdit">
                  <PhCheck :size="14" weight="bold" /> {{ t('mindUi.editDone') }}
                </ActionButton>
                <ActionButton variant="secondary" fit class="rp-foot-action" @click="cancelEdit">
                  <PhX :size="14" weight="bold" /> {{ t('common.actions.cancel') }}
                </ActionButton>
              </template>
            </NoteEditor>
          </template>
        </template>
        <FirstUseEmptyState v-else class="ntp-empty-state ntp-detail-empty"
          :title="store.timeline.length ? t('mindThreePane.chooseNote') : t('mindThreePane.detailEmptyTitle')"
          :description="store.timeline.length ? t('mindThreePane.chooseNoteHint') : store.filterQ.trim() ? t('mindThreePane.noMatchesHint') : t('mindThreePane.detailEmptyHint')">
          <template #icon><PhNotePencil :size="24" weight="regular" /></template>
        </FirstUseEmptyState>
      </div>
      <aside v-if="selected" class="ntp-info">
        <div class="info-sec">
          <div class="info-title">{{ t('mindThreePane.info') }}</div>
          <div class="kv kv-record-date">
            <span class="k">{{ t('mindThreePane.recordDate') }}</span>
            <div class="record-date-value">
              <DatePicker
                :model-value="selectedRecordDate"
                :max="todayKey"
                :show-clear="false"
                :placeholder="t('mind.chooseDateShort')"
                @update:model-value="onRecordDateChange"
              />
            </div>
          </div>
          <div class="kv"><span class="k">{{ t('mindThreePane.created') }}</span><span class="v">{{ fullTime(selected, 'createdAt') }}</span></div>
          <div class="kv"><span class="k">{{ t('mindThreePane.updated') }}</span><span class="v">{{ fullTime(selected, 'updatedAt') }}</span></div>
          <div class="kv"><span class="k">{{ t('mindThreePane.words') }}</span><span class="v">{{ wordCount }}</span></div>
        </div>
        <div class="info-sec">
          <div class="info-title">{{ t('mindThreePane.refs') }}</div>
          <!-- 本体单引用 + 正文行内 [[type:id|label]] 引用一起去重列出 -->
          <div v-if="allRefs.length" class="ref-list">
            <button
              v-for="r in allRefs" :key="`${r.type}:${r.id}`"
              type="button" class="mind-ref ntp-ref-chip" :title="refTypeLabel(r.type)"
              @click="openNodeRef(r)"
            >
              <ReferenceTypeIcon :type="r.type" :size="12" class="mind-ref-icon" />
              <span class="mind-ref-label">{{ r.label }}</span>
            </button>
          </div>
          <div v-else class="info-empty">{{ t('mindThreePane.noRefs') }}</div>
        </div>
      </aside>
    </section>
  </div>
</template>

<script setup lang="ts">
import ReferenceTypeIcon from '@/components/common/icons/ReferenceTypeIcon.vue'
import SelectionToolbar from '@/components/common/selection/SelectionToolbar.vue'
import { readRenderedSelection } from '@/components/common/selection/selectionDraft'

import { NOTE_COLOR_OPTIONS, notePaletteAccent, notePaletteOption } from '@/utils/projectColors'
import SkeletonGate from '@/components/common/feedback/skeleton/SkeletonGate.vue'
import NoteDetailSkeleton from '@/components/common/feedback/skeleton/NoteDetailSkeleton.vue'
import PageSkeleton from '@/components/common/feedback/skeleton/PageSkeleton.vue'

import { flashNoteTarget } from './utils/flashNoteTarget'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { PhCheck, PhCheckSquare, PhNotePencil, PhPencilSimple, PhPlus, PhTrash, PhX } from '@phosphor-icons/vue'
import { showAppError, showAppNotice } from '@/composables/core/useAppToast'
import { confirmDialog } from '@/composables/core/useConfirmDialog'
import { MindConflictError, useMindStore } from '@/stores/mind'
import { useLiveStore } from '@/stores/live'
import { useProjectStore } from '@/stores/projects'
import { useFilesCacheStore } from '@/stores/filesCache'
import { useMindRefActions } from '@/composables/mind/useMindRefActions'
import { canLeaveNoteEditor, commitNoteEdit } from '@/composables/mind/noteEditCommit'
import { mindPreviewText, mindReferenceLabels } from '@/utils/mindReferences'
import { mdToPreviewHtml, splitMindTitleBody, toggleTaskInMd, combineTitleBody, MIND_REF_RE } from '@/composables/mind/useMindEditor'
import { vMindPreview } from './directives/mindPreview'
import { localDateTimeToUtcIso, localDayKey, parseUtc } from '@/utils/dateAttribution'
import type { MindNote } from '@/services/api'
import { persistMindNoteDraft } from './utils/noteDraft'
import { useFileOpenAccess } from '@/services/fileOpenAccess'
import NoteEditor from './components/NoteEditor.vue'
import MindToolbar from './components/MindToolbar.vue'
import DateIndex from './components/DateIndex.vue'
import FirstUseEmptyState from '@/components/common/layout/FirstUseEmptyState.vue'
import ActionButton from '@/components/common/controls/ActionButton.vue'
import DatePicker from '@/components/common/controls/DatePicker.vue'

const store = useMindStore()
const liveStore = useLiveStore()
const route = useRoute()
const router = useRouter()
const projectStore = useProjectStore()
const filesCache = useFilesCacheStore()
const { t } = useI18n()
const createDroppedReference = useFileOpenAccess()?.createDroppedReference
const { openMindRef } = useMindRefActions()
const initialLoading = computed(() => store.loading && !store.loaded && !store.notes.length)

const listRef = ref<HTMLElement | null>(null)
const selectedId = ref<number | null>(null)
const dateIndexGroups = computed(() => [...store.timeline].reverse().map(group => ({ date: group.date, count: group.items.length })))
// 时间流默认最新日期在首项；滑条刻度反向排列，因此最新日期是最后一个索引。
const dateIndexCenter = ref(Math.max(0, store.timeline.length - 1))
const dateNavigationActive = ref(false)

onMounted(() => {
  if (!store.loaded) {
    // 搜索目标按 ID 读取，不等时间流首屏或逐页遍历；首屏并行加载用于填充周边时间线。
    void store.fetchNotes().catch(() => { /* 全局拦截器已提示；留在空态供用户重试 */ })
    if (route.query.object_id != null) void openRequestedNote()
  }
  else void openRequestedNote()
  document.addEventListener('click', closeColorPicker)
})
onBeforeUnmount(() => {
  const draftId = pendingNewId.value
  const draft = draftId == null ? null : store.notes.find(note => note.id === draftId) ?? null
  if (draft) {
    const content = editing.value ? combineTitleBody(editTitle.value.trim(), editMd.value) : draft.contentMd
    if (!content.trim()) removeEmptyDraft(draft)
    else if (editing.value) void applyEdit(draft)
  }
  document.removeEventListener('click', closeColorPicker)
})

// 当前选中的便签。数据刷新（勾待办 / 其他端改动）后 store.notes 是同引用替换，
// 这里按 id 重新 find，保证读到的是最新字段。
const selected = computed(() => store.notes.find(n => n.id === selectedId.value) ?? null)
const previewBody = ref<HTMLElement | null>(null)
function readPreviewSelection() {
  const note = selected.value
  const snapshot = readRenderedSelection(previewBody.value)
  if (!note || note.id <= 0 || !snapshot) return null
  const label = selectedTitle.value || String(note.id)
  return { ...snapshot, location: label, version: note.version,
    resolve: () => ({ type: 'canvas_note' as const, id: note.id, label }) }
}
const selectedRecordDate = computed(() => selected.value ? localDayKey(parseUtc(selected.value.capturedAt)) : '')
const recordDateSaving = ref(false)

// 聊天跳转可通过 query 首次进入，也可在本页重复点击时通过 gugu:open-object 事件触发。
async function openRequestedNote(requestedId = Number(route.query.object_id)) {
  if (!Number.isFinite(requestedId)) return
  let note = store.notes.find(item => item.id === requestedId)
  try {
    note ??= await store.fetchNoteById(requestedId) ?? undefined
  } catch {
    note = undefined
  }
  if (!note) {
    showAppNotice(t('mind.noteMissing'))
    if (Number(route.query.object_id) === requestedId) {
      await router.replace({ query: { ...route.query, object_id: undefined } })
    }
    return
  }
  selectedId.value = requestedId
  await nextTick()
  const selector = `[data-note-id="${requestedId}"]`
  let card = listRef.value?.querySelector<HTMLElement>(selector)
  if (!card && store.filterQ.trim()) {
    store.filterQ = ''
    await nextTick()
    card = listRef.value?.querySelector<HTMLElement>(selector)
  }
  if (card) {
    card.scrollIntoView({ block: 'nearest' })
    flashNoteTarget(card)
  }
  if (Number(route.query.object_id) === requestedId) {
    await router.replace({ query: { ...route.query, object_id: undefined } })
  }
}
watch(() => route.query.object_id, value => { if (value != null) void openRequestedNote(Number(value)) })
function onOpenObjectEvent(event: Event) {
  const detail = (event as CustomEvent<{ type?: string; id?: number | string }>).detail
  if (detail?.type === 'note' && detail.id != null) void openRequestedNote(Number(detail.id))
}
window.addEventListener('gugu:open-object', onOpenObjectEvent)
onBeforeUnmount(() => window.removeEventListener('gugu:open-object', onOpenObjectEvent))

// 列表变化（筛选 / 删除 / 首载）后选中项不在了 → 顺位选最新的第一条，避免右侧开天窗
watch(() => store.timeline, (groups) => {
  if (groups.length && !groups.some(g => g.items.some(n => n.id === selectedId.value))) {
    selectedId.value = groups[0].items[0]?.id ?? null
  }
  if (!groups.length) selectedId.value = null
}, { immediate: true })

// live 更新不能在编辑中覆盖当前草稿；编辑结束后再读取服务端事实。
const refreshAfterEdit = ref(false)
const committingEdit = ref(false)
let restoringSelection = false
watch(() => liveStore.rev.mind, () => {
  if (editing.value || committingEdit.value) refreshAfterEdit.value = true
  else void store.fetchNotes()
})
async function flushLiveRefresh() {
  if (!refreshAfterEdit.value || editing.value) return
  refreshAfterEdit.value = false
  await store.fetchNotes()
}

// ── 列表条目的展示拆分 ──
function partsOf(note: MindNote) { return splitMindTitleBody(note.contentMd) }
function titleOf(note: MindNote) { return partsOf(note).titleRaw.trim() || mindReferenceLabels(note.title ?? '').trim() }
function taskCount(note: MindNote) { return (note.contentMd.match(/^\s*-\s\[[ xX]\]/gm) ?? []).length }

/** 列表预览：纯文本口径，剥掉 md 标记与 [[type:id|label]] 的锚点语法只留 label */
function previewOf(note: MindNote) {
  const body = partsOf(note).body || note.contentMd
  const preview = mindPreviewText(body).slice(0, 120)
  if (preview) return preview
  return titleOf(note) ? t('mindThreePane.titleOnly') : t('mindThreePane.emptyNote')
}
// ── 阅读窗格 ──
const selectedTitle = computed(() => (selected.value ? titleOf(selected.value) : ''))
const selectedBody = computed(() => (selected.value ? partsOf(selected.value).body.trim() : ''))
const previewHtml = computed(() => mdToPreviewHtml(selectedBody.value))

/** 正文字数：剥掉 md 语法与引用锚点后按非空白字符计（中文口径） */
const wordCount = computed(() => {
  if (!selected.value) return 0
  return mindPreviewText(selected.value.contentMd).length
})

// 便签引用聚合：本体单引用（refType/refId）+ 正文行内 [[type:id|label]]，按 type:id 去重。
// 行内引用的 label 直接取自正文锚点；本体引用的 label 尽力从项目/文件缓存解析。
interface NtpNodeRef { type: string; id: number | string; label: string }
const nodeRef = computed<NtpNodeRef | null>(() => {
  const n = selected.value
  if (!n?.refType || n.refId == null) return null
  return { type: n.refType, id: n.refId, label: refLabel(n.refType, n.refId) }
})
const allRefs = computed<NtpNodeRef[]>(() => {
  const n = selected.value
  if (!n) return []
  const seen = new Set<string>()
  const out: NtpNodeRef[] = []
  const push = (type: string, id: number | string, label: string | null) => {
    if (!type || !id) return
    const key = `${type}:${id}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ type, id, label: label || `${refTypeLabel(type)} #${id}` })
  }
  if (n.refType && n.refId != null) push(n.refType, n.refId, refLabel(n.refType, n.refId))
  for (const m of n.contentMd.matchAll(new RegExp(MIND_REF_RE.source, 'g'))) {
    push(m[1], /^\d+$/.test(m[2]) ? Number(m[2]) : m[2], m[3] || null)
  }
  return out
})
function refLabel(type: string, id: number | string): string | null {
  if (type === 'project') return projectStore.projects.find(p => p.id === id)?.name ?? null
  if (type === 'file') return typeof id === 'string' ? filesCache.getFile(id)?.displayName ?? null : null
  return null
}
function refTypeLabel(type: string) { return t(`mindEditorUi.referenceTypes.${type}`, t('mindUi.object')) }
function openNodeRef(ref: NtpNodeRef) { void openMindRef(ref.type, ref.id) }

// 正文点击：待办勾选走与卡片同一条乐观锁保存路径；引用 chip 打开对应对象；
// 其余位置直接进编辑，光标落在被点的那个块（data-line-unit 与编辑器叶块同序，复用
// NoteCard 同一套契约），没有序号（正文外空白）就随 NoteEditor autofocus 落文档末尾。
function onBodyClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  const note = selected.value
  if (!note) return
  if (target instanceof HTMLInputElement && target.dataset.taskIdx !== undefined) {
    if (note.id < 0) { e.preventDefault(); void onSave(note, toggleTaskInMd(note.contentMd, Number(target.dataset.taskIdx))); return }
    // 保留原生勾选，乐观正文原位同步状态；失败时 Store 负责回滚。
    const idx = Number(target.dataset.taskIdx)
    void onSave(note, toggleTaskInMd(note.contentMd, idx))
    return
  }
  const refEl = target.closest<HTMLElement>('.mind-ref')
  if (refEl) {
    const refType = refEl.dataset.refType
    const refId = refEl.dataset.refId
    if (refType && refId) void openMindRef(refType, refId)
    return
  }
  if (target.closest('a')) return
  // 拖选文字松手时 click 仍会触发：有非空选区说明在复制文字，别拽进编辑态
  const sel = window.getSelection()
  if (sel && !sel.isCollapsed && sel.toString().length > 0) return
  const lineEl = target.closest<HTMLElement>('[data-line-unit]')
  void startEdit(lineEl ? Number(lineEl.dataset.lineUnit) : null)
}

async function onSave(note: MindNote, md: string, title?: string | null) {
  if (note.id < 0) {
    store.notes = store.notes.map(item => item.id === note.id
      ? { ...item, contentMd: md, ...(title !== undefined ? { title } : {}), version: item.version + 1, updatedAt: new Date().toISOString() }
      : item)
    return true
  }
  try {
    await store.updateNote(note.id, {
      contentMd: md,
      ...(title !== undefined ? { title } : {}),
      version: note.version,
    })
  } catch (e) {
    if (e instanceof MindConflictError) {
      await store.fetchNotes()
      showAppNotice(t('mind.updatedElsewhere'))
      return false
    } else {
      showAppError(t('mind.saveFailed'))
      return false
    }
  }
  return true
}

// ── 阅读窗格编辑态：标题独占输入位 + 正文进 NoteEditor（与卡片编辑同一台 TipTap）──
const editing = ref(false)
const editTitle = ref('')
const focusEditTitle = ref(false)
const editMd = ref('')
const titleInputRef = ref<HTMLTextAreaElement | null>(null)
const noteEditorRef = ref<InstanceType<typeof NoteEditor> | null>(null)
const readingRef = ref<HTMLElement | null>(null)
const compactNoteToolbar = ref(true)
watch(readingRef, (pane, _, onCleanup) => {
  if (!pane) return
  const observer = new ResizeObserver(([entry]) => {
    if (entry) compactNoteToolbar.value = entry.contentRect.width < 650
  })
  observer.observe(pane)
  onCleanup(() => observer.disconnect())
})

function onReadingFileDragOver(event: DragEvent) {
  if (!createDroppedReference || !event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
}

async function onReadingFileDrop(event: DragEvent) {
  if (!createDroppedReference) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (!files.length || !selected.value) return
  event.preventDefault()
  const noteId = selected.value.id
  await startEdit()
  if (selected.value?.id === noteId && editing.value) await noteEditorRef.value?.insertDroppedFiles(files)
}

function resizeTitleInput() {
  const el = titleInputRef.value
  if (!el) return
  el.style.height = 'auto'
  const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight)
  const lineCount = lineHeight > 0 ? Math.max(1, Math.round(el.scrollHeight / lineHeight)) : 1
  el.style.height = `${lineCount * lineHeight}px`
}

/** 进编辑态后把窗格和页面级滚动都归零：TipTap autofocus 的 scrollIntoView 会把
 *  overflow:hidden 窗格的滚动意图转嫁给 .page-content 祖先，表现为整页上跳、顶部区域变窄 */
function settleReadingScroll() {
  const el = readingRef.value
  if (!el) return
  el.scrollTop = 0
  el.closest<HTMLElement>('.page-content')?.scrollTo({ top: 0 })
}

async function startEdit(target: number | 'title' | null = null) {
  if (!selected.value) return
  const parts = splitMindTitleBody(selected.value.contentMd)
  editTitle.value = parts.titleMarkdown || selected.value.title || ''
  editMd.value = parts.body
  focusEditTitle.value = target === 'title' || (target === null && !editTitle.value)
  editing.value = true
  await nextTick()
  resizeTitleInput()
  await new Promise(resolve => requestAnimationFrame(resolve))
  settleReadingScroll()
  // 从正文点进来的：光标落到被点的块（NoteEditor 的 focusAtLineUnit 会顺带重算补全下拉）；
  // 工具栏入口且无标题便签：光标落标题位，引导先写标题
  if (typeof target === 'number') noteEditorRef.value?.focusAtLineUnit(target)
  else if (focusEditTitle.value) titleInputRef.value?.focus()
}
function cancelEdit() {
  const note = selected.value
  editing.value = false
  // 新建笔记尚未落库，取消时只丢弃本地草稿。
  if (note && pendingNewId.value === note.id) removeEmptyDraft(note)
  void flushLiveRefresh()
}

/** 新建草稿尚未落库，删除只影响当前前端状态。 */
function removeEmptyDraft(note: MindNote) {
  pendingNewId.value = null
  store.notes = store.notes.filter(n => n.id !== note.id)
}
// ── 新建：先造本地空草稿，提交有效内容时才创建服务端记录 ──
const pendingNewId = ref<number | null>(null)

onBeforeRouteLeave(() => canLeaveNoteEditor(editing.value, finishEdit))

async function createNew() {
  if (editing.value && !(await finishEdit())) return
  const unsavedDraft = pendingNewId.value == null
    ? null
    : store.notes.find(note => note.id === pendingNewId.value) ?? null
  if (unsavedDraft) {
    await selectAndEdit(unsavedDraft.id)
    return
  }
  const now = new Date().toISOString()
  const draft: MindNote = {
    id: -Date.now(), kind: 'note', title: null, color: null, contentMd: '',
    capturedAt: now, createdAt: now, updatedAt: now, version: 1,
  }
  store.notes = [draft, ...store.notes]
  pendingNewId.value = draft.id
  await selectAndEdit(draft.id)
}

async function openNewDraft() {
  store.filterQ = ''
  if (editing.value && pendingNewId.value != null && pendingNewId.value === selectedId.value) {
    titleInputRef.value?.focus()
    return
  }
  await createNew()
}

defineExpose({ openNewDraft })

/** 等待选中状态渲染后再切入编辑，避免选中 watcher 覆盖编辑态。 */
async function selectAndEdit(id: number) {
  selectedId.value = id
  await nextTick()
  await startEdit()
}

async function finishEdit() {
  const note = selected.value
  if (!note) return false
  const saved = await commitNoteEdit(editing, committingEdit, () => applyEdit(note))
  if (saved) {
    await flushLiveRefresh()
  }
  return saved
}

function selectNote(id: number) {
  if (committingEdit.value && id !== selectedId.value) return
  selectedId.value = id
}

/** 把编辑态的标题和正文拼回 contentMd，再落库或更新样例数据。 */
async function applyEdit(note: MindNote): Promise<boolean> {
  const md = combineTitleBody(editTitle.value.trim(), editMd.value)
  const title = editTitle.value.trim() || null
  if (pendingNewId.value === note.id) {
    if (!md.trim() && !title) {
      removeEmptyDraft(note)
      return true
    }
    try {
      const created = await persistMindNoteDraft(note, md, title, data => store.createNote(data))
      if (!created) return false
      store.notes = store.notes.filter(item => item.id !== note.id)
      if (selectedId.value === note.id) selectedId.value = created.id
      pendingNewId.value = null
    } catch {
      showAppError(t('mind.recordFailed'))
      return false
    }
    return true
  }
  if (md === note.contentMd && title === note.title) return true
  if (note.id < 0) {
    // 样例数据（负 id）只改内存态，绝不落库
    store.notes = store.notes.map(n => n.id === note.id
      ? { ...n, title, contentMd: md, version: n.version + 1, updatedAt: new Date().toISOString() }
      : n)
    return true
  }
  return await onSave(note, md, title)
}

// 切换选中便签即退出编辑；除显式「取消」外所有退出路径默认保存。此时 selected 已指向
// 新条目，按 oldId 从 notes 里找回被切走的那条再收尾；保存失败时保留草稿以便重试。
watch(selectedId, async (_newId, oldId) => {
  if (restoringSelection) {
    restoringSelection = false
    return
  }
  if (!editing.value) return
  const prev = oldId == null ? null : store.notes.find(n => n.id === oldId) ?? null
  if (!prev) return
  const saved = await commitNoteEdit(editing, committingEdit, () => applyEdit(prev))
  if (saved) {
    await flushLiveRefresh()
  } else if (oldId != null) {
    restoringSelection = true
    selectedId.value = oldId
  }
})

// ── 颜色：卡片上的颜色球，点击弹出选择（含默认纸色），选完球即新色 ──
// 颜色只改 color 字段，不牵动 contentMd/version 冲突判定（与 NotesView.onColor 同口径）
const openColorFor = ref<number | null>(null)

function toggleColorPicker(id: number) {
  openColorFor.value = openColorFor.value === id ? null : id
}
function pickColor(note: MindNote, color: string | null) {
  openColorFor.value = null
  void onColor(note, color)
}
// 点卡片外任意处收起弹层（卡片本体/色球都有 stop，不会误收）
function closeColorPicker() { openColorFor.value = null }

async function onColor(note: MindNote, color: string | null) {
  if (note.id < 0) {
    store.notes = store.notes.map(n => n.id === note.id ? { ...n, color } : n)
    return
  }
  try {
    await store.updateNote(note.id, { color, version: note.version })
  } catch {
    showAppError(t('mind.colorSaveFailed'))
  }
}

// ── 删除：confirmDialog 危险确认（前端规范禁原生 confirm），负 id 样例只删内存 ──
async function onDelete(note: MindNote | null | undefined) {
  if (!note) return
  if (!await confirmDialog({
    title: t('mindThreePane.delTitle'),
    message: t('mindThreePane.delMessage'),
    tone: 'danger',
    confirmText: t('mindUi.delete'),
  })) return
  if (note.id < 0) {
    store.notes = store.notes.filter(n => n.id !== note.id)
    return
  }
  try {
    await store.deleteNote(note.id)
  } catch {
    showAppError(t('mind.deleteFailed'))
  }
}

// ── 时间 / 日期标签 ──
function timeHM(note: MindNote) {
  const d = parseUtc(note.capturedAt)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function fullTime(note: MindNote, field: 'capturedAt' | 'createdAt' | 'updatedAt' = 'capturedAt') {
  const d = parseUtc(note[field])
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${day} ${timeHM(note)}`
}
const todayKey = localDayKey(new Date())
const yesterdayKey = localDayKey(new Date(Date.now() - 86400e3))
async function onRecordDateChange(date: string) {
  const note = selected.value
  if (!note || !date || date === selectedRecordDate.value || recordDateSaving.value) return
  const capturedAt = localDateTimeToUtcIso(date)
  if (note.id < 0) {
    // 新建草稿和样例笔记只改前端记录日期；新建草稿提交时会带上该值。
    store.notes = store.notes.map(item => item.id === note.id ? { ...item, capturedAt } : item)
    return
  }
  recordDateSaving.value = true
  try {
    await store.updateNote(note.id, { capturedAt, version: note.version })
  } catch (e) {
    if (e instanceof MindConflictError) {
      await store.fetchNotes()
      showAppNotice(t('mind.updatedElsewhere'))
    } else {
      showAppError(t('mind.saveFailed'))
    }
  } finally {
    recordDateSaving.value = false
  }
}
function dayLabel(date: string) {
  if (date === todayKey) return t('calendar.today')
  if (date === yesterdayKey) return t('mindThreePane.yesterday')
  const [, m, d] = date.split('-')
  return t('mindThreePane.dayLabel', { month: +m, day: +d })
}

// ── 滚动联动 ──
// 日历选择日期 → 列表滚到对应日期分组（DatePicker 的 allowed-dates 已限定只选有记录的日期）
watch(() => store.jumpTarget, (date) => {
  if (!date || !listRef.value) return
  const group = store.timeline.find(group => group.date === date)
  if (group) {
    if (!group.items.some(note => note.id === selectedId.value)) selectNote(group.items[0].id)
    scrollToDate(date, 'smooth')
    return
  }
  if (date === todayKey && store.timeline.length) {
    showAppNotice(t('mind.noToday'))
    // 时间流按日期倒序；今天没有便签时，落到最近的已有日期。
    scrollToDate(store.timeline[0].date, 'smooth')
  }
})
watch(dateIndexGroups, async () => {
  await nextTick()
  updateDateIndexFromList()
}, { flush: 'post', immediate: true })

function scrollToDate(date: string, behavior: ScrollBehavior) {
  const list = listRef.value
  const label = list?.querySelector<HTMLElement>(`.ntp-day-label[data-date="${date}"]`)
  if (!list || !label) return
  const listTop = list.getBoundingClientRect().top
  const labelTop = label.getBoundingClientRect().top
  list.scrollTo({ top: list.scrollTop + labelTop - listTop - listContentInset(list), behavior })
}

function listContentInset(list: HTMLElement) {
  const paddingTop = Number.parseFloat(getComputedStyle(list).paddingTop)
  return Number.isFinite(paddingTop) ? paddingTop : 0
}

function updateDateIndexFromList() {
  const list = listRef.value
  if (!list) return
  const labels = [...list.querySelectorAll<HTMLElement>('.ntp-day-label[data-date]')]
  if (!labels.length) return
  const listTop = list.getBoundingClientRect().top + listContentInset(list) + 1
  let active = labels[0]
  for (const label of labels) {
    if (label.getBoundingClientRect().top > listTop) break
    active = label
  }
  const index = dateIndexGroups.value.findIndex(group => group.date === active.dataset.date)
  if (index >= 0) dateIndexCenter.value = index
}

function dateAtFraction(fraction: number) {
  const index = Math.max(0, Math.min(dateIndexGroups.value.length - 1, Math.round(fraction)))
  return dateIndexGroups.value[index]?.date ?? ''
}

function onDateScrub(fraction: number) {
  dateNavigationActive.value = true
  const date = dateAtFraction(fraction)
  if (date) scrollToDate(date, 'instant')
}

function onDateSnap(date: string) {
  dateNavigationActive.value = false
  const index = dateIndexGroups.value.findIndex(group => group.date === date)
  if (index >= 0) dateIndexCenter.value = index
  scrollToDate(date, 'instant')
}

// 列表滚近底部 → 追加更早的日期（与时间流的 load-more 同一份数据通道）
function onListScroll() {
  const el = listRef.value
  if (!el) return
  if (!dateNavigationActive.value) updateDateIndexFromList()
  if (el.scrollTop + el.clientHeight < el.scrollHeight - 240) return
  if (store.hasMore && !store.loadingMore) void store.loadMoreNotes()
}
function refreshNotesOnReturn() { if (document.visibilityState === 'visible') void store.fetchNotes() }
onMounted(() => {
  window.addEventListener('focus', refreshNotesOnReturn)
  document.addEventListener('visibilitychange', refreshNotesOnReturn)
  refreshNotesOnReturn()
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', refreshNotesOnReturn)
  document.removeEventListener('visibilitychange', refreshNotesOnReturn)
})
</script>

<style scoped>
.ntp-layout {
  display: grid; grid-template-columns: 316px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  gap: var(--space-md);
  height: 100%; min-height: 0;
  padding: 0 var(--space-xl) var(--space-xl);
}
.ntp-toolbar { grid-column: 1 / -1; }

/* ── 栏 1：日期分组列表 ── */
.ntp-list {
  /* Flex 项默认 min-width:auto，会被便签预览中的长无空格字符串撑开，覆盖固定栏宽。 */
  min-width: 0; min-height: 0;
  display: flex; flex-direction: column;
}
.ntp-list-surface {
  flex: 1; min-width: 0; min-height: 0;
  display: flex; flex-direction: column;
  padding: var(--page-content-inset);
}
.ntp-list-surface > .ntp-date-index {
  flex: none; position: relative; z-index: 2;
  /* 让滚动视口覆盖可见滑条的大半段；滑条在上层，卡片滚过时由视口 mask 渐隐。 */
  height: 82px; margin: 0 2px -66px;
}
.ntp-list-scroll {
  /* 补回被覆盖的上半段，让卡片初始位置保持不变。 */
  /* 横向扩展滚动视口并补足内容内边距，给卡片外阴影留空间且不改变卡片几何位置。 */
  flex: 1; min-width: 0; min-height: 0; overflow-y: auto; margin-inline: calc(-1 * var(--space-xs)); padding: calc(var(--space-xl) + var(--space-xs)) var(--space-xs) var(--page-content-inset);
  /* 顶部渐变淡出到日期滑条下方，底部渐隐到新建按钮上方，避免卡片硬切。 */
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 40px, #000 calc(100% - 64px), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 40px, #000 calc(100% - 64px), transparent 100%);
}
.ntp-state { color: var(--text-secondary); }
.ntp-empty-state { --empty-description-width: 220px; }
.ntp-loading-skeleton { padding: var(--space-lg); }
.ntp-loading { display: flex; align-items: center; justify-content: center; gap: var(--space-sm); color: var(--text-secondary); font-size: 12.5px; line-height: 1.5; }
.ntp-spinner {
  width: 15px; height: 15px; flex: none; box-sizing: border-box; display: inline-block;
  border: 2px solid color-mix(in srgb, var(--text-primary) 13%, transparent);
  border-top-color: var(--color-primary); border-radius: 50%; animation: ntp-spin 0.8s linear infinite;
}
@keyframes ntp-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ntp-spinner { animation: none; } }
.ntp-loading-more { min-height: 38px; padding: var(--space-sm) var(--space-sm) var(--space-md); }
.ntp-day-label {
  display: flex; align-items: baseline; gap: var(--space-sm);
  padding: var(--space-md) var(--space-xs) var(--space-sm); font-size: 12px; font-weight: 600; color: var(--text-secondary);
}
.ntp-day-label:first-child { padding-top: var(--space-xs); }
.ntp-day-label .n { font-weight: 400; opacity: var(--mind-notes-meta-opacity, 0.7); }
.ntp-item {
  position: relative; display: block; width: 100%; text-align: left;
  padding: var(--space-md); margin-bottom: var(--space-xs);
  /* 不能加 overflow:hidden——颜色弹层要从卡片向上弹出，裁剪会把弹层吃掉 */
  background: var(--mind-notes-list-card-bg); border: 1px solid transparent; border-radius: var(--radius-sm);
  box-shadow: var(--elevation-card); cursor: pointer; color: inherit; font-family: inherit;
  transition: var(--card-motion), box-shadow var(--motion-hover-card) ease;
}
.ntp-item:hover { transform: translateY(-1px); border-color: var(--border-hover); box-shadow: var(--elevation-card-hover); }
.ntp-item:focus-visible { outline: 2px solid var(--border-focus); outline-offset: -2px; }
.ntp-item.selected {
  border-color: var(--mind-note-border-selected);
}
.ntp-item::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--card-hover-overlay);
  box-shadow: inset 0 1px 0 var(--highlight-soft);
  opacity: 0;
  transition: opacity var(--hover-motion-card);
  pointer-events: none;
}
.ntp-item:hover::after { opacity: 1; }
.ntp-item > * { position: relative; z-index: 1; }
/* 便签四色 tint 消费主题 token（tokens/components/mind.css 定义亮暗两套值）——
   不能像 NoteCard 旧底稿那样硬编码浅色 rgb，暗色下会变成浅底配浅字不可读 */
.ntp-item.tint-palette { background: var(--note-paper-palette); }
.ni-head { display: flex; align-items: center; gap: var(--space-sm); margin-bottom: var(--space-xs); }
.ni-time { font-size: 11px; color: var(--text-secondary); opacity: var(--mind-notes-meta-opacity, 0.85); font-variant-numeric: tabular-nums; flex: none; }
.ni-title {
  flex: 1; min-width: 0; font-size: 13.5px; line-height: 1.4; font-weight: 600; color: var(--text-primary);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-bottom: var(--space-xs); margin-bottom: calc(-1 * var(--space-xs));
}
.ni-preview {
  font-size: 12.5px; color: var(--text-secondary); line-height: 1.55;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  margin-bottom: var(--space-sm);
}
.ni-preview.no-title { -webkit-line-clamp: 3; color: var(--text-primary); font-weight: 500; }
.ni-foot { display: flex; align-items: center; gap: var(--space-sm); min-height: 18px; }
.ntp-item > .ni-delete {
  position: absolute; inset-inline-end: 13px; inset-block-start: 50%; translate: 0 -50%;
  background: color-mix(in srgb, var(--status-danger) 12%, var(--surface-card-solid));
}
.ntp-item > .ni-delete:hover { background: color-mix(in srgb, var(--status-danger) 20%, var(--surface-card-solid)); }
/* 颜色球：即当前颜色指示；点击向右展开抽屉选择（默认纸色 = 棋盘格），选完球即新色。
   抽屉沿用 NoteEditor 样式/插入抽屉的「max-width 从 0 长开」模式，不用浮层 */
.color-dot-wrap { position: relative; display: inline-flex; align-items: center; }
.ni-dot-btn {
  flex: none; width: 14px; height: 14px; border-radius: 50%; padding: 0; cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.85); box-shadow: 0 1px 2px rgba(80, 90, 110, 0.18);
  transition: transform 0.12s, box-shadow 0.12s;
}
.ni-dot-btn:hover { transform: scale(1.12); }
.ni-dot-btn.open { box-shadow: 0 0 0 2px var(--color-primary), 0 1px 2px rgba(80, 90, 110, 0.18); }
.ni-dot-btn.none { background: repeating-conic-gradient(#dcdce2 0% 25%, #fff 0% 50%) 0 0 / 6px 6px; }
.color-drawer {
  display: inline-flex; align-items: center; gap: var(--space-xs);
  max-width: 0; opacity: 0; overflow: hidden;
  transition: max-width 0.18s cubic-bezier(0.65, 0, 0.35, 1), opacity 0.14s ease;
}
.color-drawer.open { max-width: 140px; opacity: 1; }
/* 与本体球的间隔放抽屉内部：闭合时被 overflow 裁掉不占位，展开时才出现 */
.color-drawer .pop-dot:first-child { margin-left: var(--space-xs); }
.pop-dot {
  flex: none; width: 12px; height: 12px; border-radius: 50%; padding: 0; cursor: pointer;
  border: 1px solid rgba(255, 255, 255, 0.85); box-shadow: 0 1px 2px rgba(80, 90, 110, 0.18);
}
.pop-dot.none { background: repeating-conic-gradient(#dcdce2 0% 25%, #fff 0% 50%) 0 0 / 6px 6px; }
.ni-task { display: inline-flex; align-items: center; gap: var(--space-xs); font-size: 11px; color: var(--text-secondary); }

/* 新建笔记：列表底部整宽胶囊，标准 ActionButton 只接管几何宽度 */
.ntp-new { width: 100%; height: 38px; min-height: 38px; flex: none; margin-top: var(--space-sm); }

/* ── 栏 2+3：阅读 + 信息同一块玻璃 ── */
.ntp-detail {
  min-width: 0; min-height: 0;
  display: grid; grid-template-columns: minmax(0, 1fr) 264px;
  overflow: hidden;
}
.ntp-detail[class*="tint-"] {
  --glass-card-background: var(--ntp-detail-note-paper);
  border-color: color-mix(in srgb, var(--glass-card-border) 90%, var(--ntp-detail-note-paper));
}
.ntp-detail.tint-palette { --ntp-detail-note-paper: var(--note-paper-palette); }
.ntp-detail.empty { grid-template-columns: minmax(0, 1fr); }
.ntp-reading {
  flex: 1; min-width: 0; min-height: 0;
  display: flex; flex-direction: column; overflow-y: auto; padding: var(--page-content-inset);
}
.ntp-reading.editing { overflow: hidden; padding-block-end: 0; container-type: inline-size; }
.ntp-detail.empty .ntp-reading { display: grid; place-items: center; }
.ntp-detail-empty { max-width: 320px; --empty-description-width: 260px; }
.ntp-detail-empty.ntp-loading { flex-direction: column; gap: var(--space-sm); text-align: center; }
.rp-title-row { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-sm); margin: 0; }
/* 浏览器原生 input 的文字垂直居中与 h1 字形基线有约 1px 的差异，预览标题微调对齐编辑态。 */
.rp-title { position: relative; flex: 1; min-width: 0; top: 1px; font-size: 23px; font-weight: 700; line-height: 1.35; margin: 0; color: var(--text-primary); }
.rp-title-button {
  display: block; width: 100%; padding: 0; border: 0; background: transparent;
  color: inherit; font: inherit; text-align: left; overflow-wrap: anywhere; cursor: text;
}
/* 两种模式的正文滚动区都贴着标题分割线。 */
.rp-divider { border-bottom: 1px solid color-mix(in srgb, var(--text-primary) 8%, transparent); margin: var(--space-md) 0 0; }
/* 编辑态复用阅读态标题行与分割线结构；显式覆盖全局输入框控件高度，避免通用
   表单尺寸和下边距把标题基线与分割线间距挤偏。 */
.rp-title-input {
  position: relative; top: 1px;
  flex: 1; min-width: 0; width: 100%; min-height: 1.35em; box-sizing: border-box; padding: 0;
  border: 0;
  border-radius: 0; outline: none; background: transparent;
  margin: 0;
  font: 700 23px/1.35 var(--font-sans); color: var(--text-primary);
  caret-color: var(--input-caret-color); resize: none; overflow: hidden; white-space: pre-wrap; overflow-wrap: anywhere;
}
.rp-title-input::placeholder { color: var(--text-secondary); opacity: 0.55; font-weight: 500; }
.ntp-reading.editing .rp-title-row:focus-within + .rp-divider { border-bottom-color: color-mix(in srgb, var(--color-primary) 40%, transparent); }
/* 正文区自占剩余高度滚动，底部操作区（编辑/删除）钉在窗格底部，与编辑态 Done/Cancel 同位 */
.rp-body-wrap {
  flex: 1; min-width: 0; min-height: 0; overflow-y: auto;
}
.rp-empty-note { margin-top: var(--space-md); color: var(--text-secondary); font-size: 13px; }
.rp-body { font-size: 14px; margin-top: var(--space-md); }
.rp-divider + .rp-body-wrap,
.rp-divider + .rp-editor :deep(.ne-body) {
  /* 留白随正文一起滚动，滚动视口仍贴着分割线。 */
  padding-block-start: var(--space-xs);
}
.rp-divider + .rp-body-wrap :is(.rp-body, .rp-empty-note) { margin-top: 0; }
.ntp-reading:has(> .rp-foot) { padding-block-end: 0; }
.rp-foot,
.rp-editor :deep(.ne-toolbar.app-card-actions) {
  --card-actions-inset: var(--page-content-inset);
  --card-actions-control-height: 38px;
  gap: var(--space-xs);
  padding: calc(var(--card-actions-padding-block) + 1px) var(--page-content-inset) var(--card-actions-padding-block);
}
.rp-foot .app-action-button.is-secondary,
.rp-editor :deep(.app-action-button.is-secondary) {
  --action-secondary-bg: var(--surface-card-solid);
}
html[data-theme='dark'] .rp-foot .app-action-button.is-secondary,
html[data-theme='dark'] .rp-editor :deep(.app-action-button.is-secondary) {
  --action-secondary-border: color-mix(in srgb, var(--content-primary) 24%, transparent);
  --action-secondary-border-hover: color-mix(in srgb, var(--content-primary) 40%, transparent);
}
.rp-foot-action { height: 38px; min-height: 38px; }
/* 宽窗格顶层块间距统一锁 3px：mind-content 的 0.2em 是 em 口径，15px 标题算 3px、
   14px 正文算 2.8px 混着不齐；窗格字号已锁 14/15px，间距钉成同值，两模式同源一致 */
.rp-body > * + *,
.rp-editor :deep(.ProseMirror > * + *) { margin-top: var(--space-xs); }
/* 编辑态：排版与只读预览完全同口径——mind-content 基础 13px 是窄卡片口径，宽窗格
   两边一起抬到 14px；标题行与只读大标题同字号（ne-body h1 默认 15px 是卡片口径）；
   小节标题对齐只读视图的 15px；工具栏图标比卡片编辑态大一档（阅读窗格宽、密度低）；
   工具栏/完成取消钉底，底部只留 12px 呼吸空间 */
.rp-editor { flex: 1; display: flex; flex-direction: column; min-height: 0; }
.rp-editor :deep(.ne-body) { flex: 1; min-height: 0; overflow-y: auto; }
.rp-editor :deep(.ProseMirror) { font-size: 14px; }
/* 宽笔记窗格的工具按钮整体放大，尺寸与间距由 NoteEditor 统一消费，避免主工具和抽屉
   选项被各自的局部规则覆盖成不同点击盒子。 */
.rp-editor :deep(.ne-toolbar) {
  --ne-tool-size: 30px; --ne-toolbar-gap: var(--space-xs); --ne-drawer-max-width: 180px;
}
/* 编辑器把所有 md 标题级别折叠成 h1（markdownToDoc level:1）：其余 h1 一律 15px
   对齐 .md-preview h1（笔记标题改由独立的标题输入位承担，不再依赖首块 h1 字号）。
   不写 margin——顶层块间距归 mind-content 的 owl selector 统一管，写了 0 会压过它，
   标题与上下文的间距就比阅读态小 */
.rp-editor :deep(.ProseMirror h1) { font-size: 15px; font-weight: 700; }
.rp-editor :deep(.ProseMirror h2),
.rp-editor :deep(.ProseMirror h3) { font-size: 15px; font-weight: 700; }
.rp-editor :deep(.ne-tool svg),
.rp-editor :deep(.ne-style-item svg) { width: 16px; height: 16px; }
.rp-editor :deep(.ne-toolbar-actions) { display: inline-flex; align-items: center; gap: var(--space-xs); }
@container (width < 650px) {
  .rp-editor :deep(.ne-toolbar.app-card-actions) { --ne-tool-size: 26px; }
  .rp-editor :deep(.ne-toolbar-main) { flex: 1 0 200px; min-width: min(100%, 200px); flex-wrap: wrap; }
  .rp-editor :deep(.ne-toolbar-link-open .ne-toolbar-main) { flex-basis: 275px; }
}

.ntp-ref-chip {
  appearance: none;
  min-width: 0;
  margin: 0;
  font-family: inherit;
  line-height: 1.5;
  text-align: start;
}
.ref-list { display: flex; flex-direction: column; align-items: flex-start; gap: var(--space-xs); }

/* ── 信息栏：与阅读窗格同一块玻璃，用内容色细分隔线分区 ── */
.ntp-info {
  min-height: 0; overflow-y: auto;
  padding: var(--page-content-inset);
  border-left: 1px solid color-mix(in srgb, var(--text-primary) 8%, transparent);
}
.info-sec + .info-sec {
  margin-top: var(--space-md); padding-top: var(--space-md);
  border-top: 1px solid color-mix(in srgb, var(--text-primary) 8%, transparent);
}
.info-title { font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-bottom: var(--space-sm); }
.kv { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-sm); padding: var(--space-xs) 0; }
.kv .k { font-size: 12px; color: var(--text-secondary); opacity: var(--mind-notes-meta-opacity, 0.8); flex: none; }
.kv .v { font-size: 12.5px; color: var(--text-primary); font-variant-numeric: tabular-nums; }
.record-date-value { display: flex; align-items: center; justify-content: flex-end; width: 98px; flex: 0 0 98px; min-width: 0; }
.record-date-value :deep(.dp-wrap) { width: 100%; }
.record-date-value :deep(.dp-input) { min-height: 30px; padding: var(--space-xs) var(--space-sm); box-sizing: border-box; font-size: 12px; }
.info-empty { font-size: 12px; color: var(--text-secondary); opacity: var(--mind-notes-meta-opacity, 0.75); line-height: 1.6; }
</style>
<!-- 只读正文的排版结构（np-tasks / np-quote / 代码块…）是全局样式，NoteCard.vue 用同一份；
     本页独立于 Mind 路由挂载时也要加载它，否则任务/引用块退化为裸列表 -->
<style src="./components/mind-content.css"></style>
