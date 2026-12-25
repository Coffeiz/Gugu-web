<template>
  <div class="canvas-page" :class="{ 'is-desktop-shell': isDesktopShell }">
    <MindCanvas
      ref="canvasRef"
      class="canvas-page-canvas"
      :class="{ 'canvas-page-canvas-ready': canvasReady }"
      :canvas-key="activeCanvasId"
      :items="store.canvasItems"
      :relations="store.canvasRelations"
      :relation-anchors="relationAnchors"
      @remove="removeItem"
      @return-to-drawer="returnProjectToDrawer"
      @remove-relation="removeRelation"
      @link-nodes="onLinkNodes"
      @open-ref="openRef"
      @item-moved="onItemMoved"
      @view-change="onViewChange"
      @dragover="onCanvasFileDragOver"
      @drop="onCanvasFileDrop"
    />

    <PageLoadingState v-if="initialLoading" class="canvas-page-loading" />

    <!-- 桌面抽屉留在画布内，和底部工具栏一起进入弹窗遮罩的采样范围。 -->
    <Teleport to="body" :disabled="isDesktopShell">
      <CanvasSidebar
        ref="canvasSidebarRef"
        :loading="initialLoading"
        :canvases="store.canvases"
        :active-id="activeCanvasId"
        :projects="projectStore.projects"
        :canvas-project-ids="canvasProjectIds"
        :canvas-project-ids-ready="canvasProjectIdsReady"
        :projects-loading="projectStore.loading"
        :canvas-scale="canvasRef?.camera.scale ?? 1"
        :add-project-to-canvas="addProjectAtScreen"
        :rename-canvas="renameCanvas"
        @create="createCanvas"
        @open="openCanvas"
        @delete="deleteCanvas"
        @delete-many="deleteCanvases"
        @add-project="addProjectAtCenter"
      />
    </Teleport>

    <!-- 桌面底部工具栏以实际的 L2 内容宽度为定位基准。 -->
    <Teleport to="body" :disabled="isDesktopShell">
      <CanvasToolbar
        :loading="initialLoading"
        :scale="canvasRef?.camera.scale ?? 1"
        :items="store.canvasItems"
        @create-note="createCanvasNote"
        @add-ref="addRef"
        @locate-card="locateCanvasCard"
        @zoom="delta => canvasRef?.zoomAtCenter(delta)"
        @reset-view="resetView"
      />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import PageLoadingState from '@/components/common/feedback/PageLoadingState.vue'
import { DEFAULT_CANVAS_NOTE_COLOR } from '@/utils/projectColors'
import { flashNoteTarget } from './utils/flashNoteTarget'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import type { MindCanvasItem, MindRefSuggestItem } from '@/services/api'
import { useFileOpenAccess } from '@/services/fileOpenAccess'
import { isMindFileReference } from '@/composables/mind/fileReference'
import { useMindRefActions } from '@/composables/mind/useMindRefActions'
import { showAppError, showAppNotice } from '@/composables/core/useAppToast'
import { itemSize, type RelationAnchorSides } from '@/composables/mind/useMindCanvas'
import { useMindStore } from '@/stores/mind'
import { useProjectStore } from '@/stores/projects'
import { useUiStore } from '@/stores/ui'
import { runtime, type NodeConnectionEndpoint } from '@/interaction/runtime'
import { mindCanvasObjectId } from '@/interaction/runtime/canvas'
import CanvasSidebar from './components/CanvasSidebar.vue'
import CanvasToolbar from './components/CanvasToolbar.vue'
import MindCanvas from './components/MindCanvas.vue'
import { createRelationRuntimeConnection } from './utils/relationRuntimeConnection'
const { t } = useI18n()
const createDroppedReference = useFileOpenAccess()?.createDroppedReference
import {
  setRelationRuntimeConnection as setRuntimeConnection,
  takeRelationRuntimeConnection as takeRuntimeConnection,
  transferRelationRuntimeConnection as transferRuntimeConnection,
} from './utils/relationRuntimeRegistry'

type CanvasRefItem = MindRefSuggestItem & { type: 'project' | 'file' | 'event' | 'client' | 'note' }

const store = useMindStore()
const uiStore = useUiStore()
const isDesktopShell = document.documentElement.dataset.desktopShell === 'true'
const route = useRoute()
const router = useRouter()
// 用完即清：object_id 留在地址栏的话，刷新/重进会强制跳回那张画布；
// replace 不产生历史记录，清空触发的 watch 拿到 NaN 会直接跳过。
async function consumeObjectId() {
  const requestedId = Number(route.query.object_id)
  if (!Number.isFinite(requestedId)) return undefined
  await router.replace({ query: { ...route.query, object_id: undefined } })
  return requestedId
}
const projectStore = useProjectStore()
const { openMindRef } = useMindRefActions()

const canvasRef = ref<InstanceType<typeof MindCanvas> | null>(null)
const canvasSidebarRef = ref<InstanceType<typeof CanvasSidebar> | null>(null)
// 抽屉只能在当前画布项目加载完后量项目高度，否则首帧会把已放入画布的项目计入缓存。
const canvasProjectIdsReady = ref(false)
// 画布相机初始是默认原点/1倍缩放，真实视角要等 restoreView() 异步跑完才定下来——
// 之间会有至少一帧按默认相机位置渲染，切换/进入画布时表现为"先闪一下错误位置再跳到
// 正确视角"。用这个开关在 restoreView() 完成前把画布整体藏起来，只显示后再淡入，
// 不让用户看到那一帧过渡态。
const canvasReady = ref(false)
const initialLoading = ref(true)
const activeCanvasId = computed(() => store.activeCanvasId)
// 数据库约束 uq_canvas_node 已保证同一项目在同一画布只会有一个展示项；抽屉只展示尚未摆入
// 当前画布的项目，拖入成功后由 canvasItems 的响应式更新自动移出，无需另维护一份临时状态。
const canvasProjectIds = computed(() => new Set(
  store.canvasItems
    .filter(item => item.node.kind === 'ref' && item.node.refType === 'project' && item.node.refId != null)
    .map(item => item.node.refId as number),
))
// 临时关系在后端响应前也必须保留用户实际拖出的端点，不能让 RelationLayer 按几何位置猜边。
const optimisticRelationAnchors = ref<Record<string, RelationAnchorSides>>({})
// 保存业务 relation 与实际 Runtime endpoint 的绑定。服务端会按 node id 归一无向 relation，
// 因此持久化 relation 的 src/dst 不能可靠地反推出创建时的有向 Runtime key。
const relationRuntimeConnections = ref<Record<string, NodeConnectionEndpoint>>({})
const relationAnchors = computed<Record<string, RelationAnchorSides>>(() => {
  const data = store.canvases.find(canvas => canvas.id === activeCanvasId.value)?.data
  const value = data?.relationAnchors
  const result: Record<string, RelationAnchorSides> = {}
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [id, sides] of Object.entries(value)) {
      if (!sides || typeof sides !== 'object') continue
      const { srcSide, dstSide } = sides as Partial<RelationAnchorSides>
      if ((srcSide === 'left' || srcSide === 'right') && (dstSide === 'left' || dstSide === 'right')) {
        result[id] = { srcSide, dstSide }
      }
    }
  }
  Object.assign(result, optimisticRelationAnchors.value)
  return result
})
function runtimeObjectIdForNode(nodeId: number): string | null {
  const item = store.canvasItems.find(current => current.nodeId === nodeId)
  return item ? mindCanvasObjectId(item) : null
}
watch(activeCanvasId, () => {
  for (const connection of Object.values(relationRuntimeConnections.value)) {
    runtime.unregisterNodeConnection(connection)
  }
  optimisticRelationAnchors.value = {}
  relationRuntimeConnections.value = {}
})
function setOptimisticRelationAnchor(id: number, sides: RelationAnchorSides) {
  optimisticRelationAnchors.value = { ...optimisticRelationAnchors.value, [String(id)]: sides }
}
function deleteOptimisticRelationAnchor(id: number) {
  const next = { ...optimisticRelationAnchors.value }
  delete next[String(id)]
  optimisticRelationAnchors.value = next
}
function setRelationRuntimeConnection(id: number, connection: NodeConnectionEndpoint) {
  relationRuntimeConnections.value = setRuntimeConnection(relationRuntimeConnections.value, id, connection)
}
function takeRelationRuntimeConnection(id: number): NodeConnectionEndpoint | null {
  const result = takeRuntimeConnection(relationRuntimeConnections.value, id)
  relationRuntimeConnections.value = result.registry
  return result.connection
}
function transferRelationRuntimeConnection(fromId: number, toId: number) {
  relationRuntimeConnections.value = transferRuntimeConnection(relationRuntimeConnections.value, fromId, toId)
}

onMounted(async () => {
  // 目标画布只等画布目录和自身内容；便签与项目抽屉数据后台并行加载，不阻塞搜索定位。
  if (!store.loaded) void store.fetchNotes().catch(() => {})
  if (!projectStore.projectsLoaded && !projectStore.loading) void projectStore.fetchProjects().catch(() => {})
  try {
    await store.fetchCanvases()
    const requestedId = await consumeObjectId()
    const pendingTarget = uiStore.pendingCanvasTarget
    if (pendingTarget && store.canvases.some(canvas => canvas.id === pendingTarget.canvasId)) {
      await activateCanvas(pendingTarget.canvasId)
    } else {
      if (pendingTarget) {
        uiStore.pendingCanvasTarget = null
        showAppError(t('mindUi.searchTargetMissing'))
      }
      await ensureCanvas(requestedId)
    }
    await consumePendingCanvasTarget()
  } finally {
    initialLoading.value = false
  }
})
watch(() => uiStore.pendingCanvasTarget, () => { void consumePendingCanvasTarget() })
// 聊天卡片点击：已在画布页时组件不重新挂载（query 相同时 push 还是 no-op，
// GuguChat 派发 gugu:open-object 事件），watch query + 自定义事件都接同一处理。
watch(() => route.query.object_id, async () => {
  const requestedId = await consumeObjectId()
  if (requestedId !== undefined) await ensureCanvas(requestedId)
})
window.addEventListener('gugu:open-object', onOpenObjectEvent as EventListener)
onBeforeUnmount(() => window.removeEventListener('gugu:open-object', onOpenObjectEvent as EventListener))
async function onOpenObjectEvent() {
  const requestedId = await consumeObjectId()
  if (requestedId !== undefined) await ensureCanvas(requestedId)
}
async function ensureCanvas(requestedId?: number) {
  const rememberedId = Number(localStorage.getItem('mind-last-canvas-id'))
  const requestedCanvas = Number.isFinite(requestedId) && store.canvases.some(canvas => canvas.id === requestedId)
    ? requestedId : undefined
  if (requestedId !== undefined && requestedCanvas === undefined) {
    showAppNotice(t('mindUi.referenceMissing'))
    return
  }
  const fallbackId = requestedCanvas ?? (Number.isFinite(rememberedId) && store.canvases.some(canvas => canvas.id === rememberedId)
    ? rememberedId
    : store.canvases[0]?.id)
  let id = fallbackId
  if (id == null) {
    const canvas = await store.createCanvas()
    id = canvas.id
  }
  if (!Number.isFinite(id) || !store.canvases.some(canvas => canvas.id === id)) {
    const canvas = store.canvases[0] || await store.createCanvas()
    id = canvas.id
  }
  await activateCanvas(id)
}

async function consumePendingCanvasTarget() {
  const target = uiStore.pendingCanvasTarget
  if (!target) return
  if (!store.canvasesLoaded) return
  if (!store.canvases.some(canvas => canvas.id === target.canvasId)) {
    if (uiStore.pendingCanvasTarget === target) uiStore.pendingCanvasTarget = null
    showAppError(t('mindUi.searchTargetMissing'))
    return
  }
  if (activeCanvasId.value !== target.canvasId) await activateCanvas(target.canvasId)
  if (!canvasReady.value || activeCanvasId.value !== target.canvasId) {
    if (uiStore.pendingCanvasTarget === target) uiStore.pendingCanvasTarget = null
    return
  }
  await nextTick()
  if (uiStore.pendingCanvasTarget !== target) return
  const item = store.canvasItems.find(current => current.nodeId === target.nodeId && current.canvasId === target.canvasId)
  if (item) {
    const { w, h } = itemSize(item)
    const canvas = canvasRef.value
    canvas?.centerOn(item.x + w / 2, item.y + h / 2)
    await nextTick()
    if (uiStore.pendingCanvasTarget !== target) return
    const card = (canvas?.$el as HTMLElement | undefined)?.querySelector<HTMLElement>(
      `[data-node-id="${item.nodeId}"] .canvas-note-card`,
    )
    if (card) flashNoteTarget(card)
  } else showAppError(t('mindUi.searchTargetMissing'))
  uiStore.pendingCanvasTarget = null
}

let activationSeq = 0
/** 画布 ID 的唯一切换入口；路由只负责进入画布模式，当前画布由 Store 管理。 */
async function activateCanvas(id: number) {
  if (!store.canvases.some(canvas => canvas.id === id)) {
    return
  }
  const seq = ++activationSeq
  flushViewSave()
  canvasProjectIdsReady.value = false
  canvasReady.value = false
  try {
    const loaded = await store.loadCanvas(id)
    if (!loaded) return
  } catch {
    if (seq === activationSeq) {
      canvasProjectIdsReady.value = true
      canvasReady.value = true
      showAppError(t('mindUi.loadFailed'))
    }
    return
  }
  if (seq !== activationSeq || store.activeCanvasId !== id) return
  canvasProjectIdsReady.value = true
  localStorage.setItem('mind-last-canvas-id', String(id))
  await nextTick()
  if (seq === activationSeq) {
    restoreView(id)
    canvasReady.value = true
  }
}

/** 打开画布时优先回到用户上次离开时的视角（存在 mind_maps.data_json 里）；
 *  从没保存过（新画布/迁移前的旧画布）就退而求其次，落在所有贴纸摆放的几何中心——
 *  比固定回到画布原点更可能一眼看到内容。都没有（空画布）才用默认几何原点。 */
function restoreView(id: number) {
  const canvas = canvasRef.value
  if (!canvas) return
  const saved = store.canvases.find(current => current.id === id)?.data as { x?: unknown; y?: unknown; scale?: unknown } | undefined
  if (saved && typeof saved.x === 'number' && typeof saved.y === 'number' && typeof saved.scale === 'number') {
    canvas.camera.x = saved.x
    canvas.camera.y = saved.y
    canvas.camera.scale = saved.scale
    return
  }
  if (store.canvasItems.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    for (const item of store.canvasItems) {
      const w = item.w || 244, h = item.h || 148
      minX = Math.min(minX, item.x); minY = Math.min(minY, item.y)
      maxX = Math.max(maxX, item.x + w); maxY = Math.max(maxY, item.y + h)
    }
    canvas.centerOn((minX + maxX) / 2, (minY + maxY) / 2)
    return
  }
  canvas.centerView()
}

let viewSaveTimer: ReturnType<typeof setTimeout> | null = null
let pendingViewSave: { id: number; view: { x: number; y: number; scale: number; viewport?: { width: number; height: number } } } | null = null
function onViewChange(view: { x: number; y: number; scale: number; viewport?: { width: number; height: number } }) {
  if (!canvasReady.value) return
  const id = activeCanvasId.value
  if (id == null) return
  pendingViewSave = { id, view }
  if (viewSaveTimer) clearTimeout(viewSaveTimer)
  viewSaveTimer = setTimeout(flushViewSave, 500)
}
function flushViewSave() {
  if (viewSaveTimer) clearTimeout(viewSaveTimer)
  viewSaveTimer = null
  const pending = pendingViewSave
  pendingViewSave = null
  if (pending) store.saveCanvasView(pending.id, pending.view).catch(() => {})
}
function resetView() {
  canvasRef.value?.resetScaleAtCenter()
}
onBeforeUnmount(() => {
  flushViewSave()
})

let canvasCreateQueue = Promise.resolve()
function createCanvas() {
  const run = canvasCreateQueue.then(async () => {
    const canvas = await store.createCanvas()
    await activateCanvas(canvas.id)
  })
  // 保证一次失败不会阻塞后续创建；当前这次调用仍然保留原始错误给事件处理方。
  canvasCreateQueue = run.catch(() => {})
  return run
}
async function openCanvas(id: number) {
  if (id === activeCanvasId.value) return
  await activateCanvas(id)
}
/** 删除当前画布后通过统一入口切到剩余画布；删除非当前画布只更新列表。 */
async function deleteCanvas(id: number) {
  const wasActive = id === activeCanvasId.value
  await store.deleteCanvas(id)
  if (!wasActive) return
  const next = store.canvases[0] ?? await store.createCanvas()
  await activateCanvas(next.id)
}
async function deleteCanvases(ids: number[]) {
  const uniqueIds = [...new Set(ids)]
  if (!uniqueIds.length) return
  const wasActive = activeCanvasId.value != null && uniqueIds.includes(activeCanvasId.value)
  await store.deleteCanvases(uniqueIds)
  if (!wasActive) return
  const next = store.canvases[0] ?? await store.createCanvas()
  await activateCanvas(next.id)
}

async function renameCanvas(id: number, title: string) {
  await store.renameCanvas(id, title)
}

async function removeItem(item: MindCanvasItem) {
  await store.removeCanvasItem(item.id)
}
function returnProjectToDrawer(item: MindCanvasItem) {
  const projectStatus = item.node.refType === 'project' && item.node.refId != null
    ? projectStore.projects.find(project => project.id === item.node.refId)?.status
    : null
  if (projectStatus) canvasSidebarRef.value?.openProjectStatus(projectStatus)
  void store.returnCanvasItemToDrawer(item.id).catch(() => showAppError(t('mindUi.returnFailed')))
}
async function removeRelation(id: number) {
  if (id < 0) {
    const runtimeConnection = takeRelationRuntimeConnection(id)
    if (runtimeConnection) runtime.unregisterNodeConnection(runtimeConnection)
    deleteOptimisticRelationAnchor(id)
    store.rollbackOptimisticCanvasRelation(id)
    return
  }
  const relation = store.canvasRelations.find(current => current.id === id)
  const sourceObjectId = relation ? runtimeObjectIdForNode(relation.srcNodeId) : null
  const targetObjectId = relation ? runtimeObjectIdForNode(relation.dstNodeId) : null
  const trackedRuntimeConnection = takeRelationRuntimeConnection(id)
  const runtimeConnection = trackedRuntimeConnection
    ?? (relation
      ? createRelationRuntimeConnection(
          relationAnchors.value[String(relation.id)],
          sourceObjectId,
          targetObjectId,
        )
      : null)
  try {
    await store.removeCanvasRelation(id)
  } catch (error) {
    if (trackedRuntimeConnection) setRelationRuntimeConnection(id, trackedRuntimeConnection)
    throw error
  }
  deleteOptimisticRelationAnchor(id)
  if (runtimeConnection) {
    runtime.unregisterNodeConnection(runtimeConnection)
  } else if (sourceObjectId && targetObjectId) {
    // 兼容尚未保存端点的历史 relation；新 relation 都走上面的精确注销。
    runtime.deleteNodeConnectionsBetween(sourceObjectId, targetObjectId)
  }
}
/** 贴纸边缘圆点拖到另一张贴纸上松手时触发，见 MindCanvas.vue 的 onConnectDragStart。 */
async function onLinkNodes(
  srcNodeId: number,
  dstNodeId: number,
  sides: RelationAnchorSides,
  runtimeConnection: NodeConnectionEndpoint,
) {
  // linkNodes 失败会回滚乐观连线；此前没人接住 reject，线悄悄消失让用户以为连上了。
  try {
    await linkNodes(srcNodeId, dstNodeId, sides, runtimeConnection)
  } catch {
    showAppError(t('mindUi.linkFailed'))
  }
}
async function linkNodes(
  srcNodeId: number,
  dstNodeId: number,
  sides: RelationAnchorSides,
  runtimeConnection: NodeConnectionEndpoint,
) {
  const canvasId = activeCanvasId.value
  if (canvasId == null) {
    runtime.unregisterNodeConnection(runtimeConnection)
    return
  }
  // related 在语义上仍是无向关系；画布视图则允许同一节点对用不同端点各连一条，形成 loop。
  // 先把用户这次拖出的端点换成后端归一后的方向，再和已有边逐一比较：同端点组合直接复用，
  // 另一组端点才明确请求平行边，避免手滑重复拖出一堆完全重合的线。
  const normalizeSides = (relationSrcId: number): RelationAnchorSides =>
    relationSrcId === srcNodeId
      ? sides
      : { srcSide: sides.dstSide, dstSide: sides.srcSide }
  const samePair = store.canvasRelations.filter(relation =>
    (relation.srcNodeId === srcNodeId && relation.dstNodeId === dstNodeId) ||
    (relation.srcNodeId === dstNodeId && relation.dstNodeId === srcNodeId),
  )
  for (const current of samePair) {
    // 临时关系已经代表一条正在提交的边；请求尚未返回前再次拖同一对节点，
    // 不能把它误判成“没有同端点关系”而继续创建平行边。
    if (current.id < 0) {
      // Runtime 已经在 MindCanvas.finishNodeConnection() 中登记了本次连接，
      // 但业务层拒绝与另一条 pending relation 并行提交，必须回滚 Runtime。
      runtime.unregisterNodeConnection(runtimeConnection)
      return
    }
    const existingSides = relationAnchors.value[String(current.id)]
    const normalized = normalizeSides(current.srcNodeId)
    if (existingSides?.srcSide === normalized.srcSide && existingSides.dstSide === normalized.dstSide) {
      runtime.unregisterNodeConnection(runtimeConnection)
      return
    }
  }
  const optimistic = store.addOptimisticCanvasRelation(srcNodeId, dstNodeId)
  setOptimisticRelationAnchor(optimistic.id, { ...sides })
  setRelationRuntimeConnection(optimistic.id, runtimeConnection)
  let relation: Awaited<ReturnType<typeof store.createCanvasRelation>>
  try {
    relation = await store.createCanvasRelation(srcNodeId, dstNodeId, samePair.length > 0)
  } catch (error) {
    // API 创建失败时回滚 Runtime 已登记的去重记录，否则下一次重试会被
    // 当成重复连接拒绝。
    runtime.unregisterNodeConnection(runtimeConnection)
    takeRelationRuntimeConnection(optimistic.id)
    deleteOptimisticRelationAnchor(optimistic.id)
    store.rollbackOptimisticCanvasRelation(optimistic.id)
    throw error
  }
  // 用户可能在请求返回前点击了临时连接线；这种情况下不把已创建的后端关系重新显示出来。
  if (!store.canvasRelations.some(current => current.id === optimistic.id)) {
    runtime.unregisterNodeConnection(runtimeConnection)
    takeRelationRuntimeConnection(optimistic.id)
    deleteOptimisticRelationAnchor(optimistic.id)
    await store.removeCanvasRelation(relation.id).catch(() => {})
    return
  }
  const normalized = normalizeSides(relation.srcNodeId)
  transferRelationRuntimeConnection(optimistic.id, relation.id)
  deleteOptimisticRelationAnchor(optimistic.id)
  setOptimisticRelationAnchor(relation.id, normalized)
  store.replaceOptimisticCanvasRelation(optimistic.id, relation)
  // related 是无向关系，后端会按 node id 归一 src/dst；随之交换锚点，保证存的是响应中那条边的方向。
  const persistedAnchors = Object.fromEntries(Object.entries(relationAnchors.value).filter(([id]) => Number(id) >= 0))
  await store.saveCanvasRelationAnchors(canvasId, { ...persistedAnchors, [relation.id]: normalized })
}
function openRef(item: MindCanvasItem) {
  if (item.node.kind !== 'ref' || !item.node.refType || item.node.refId == null) return
  const fileRef = item.node.refSnapshot?.fileReferenceId
  openMindRef(item.node.refType, item.node.refType === 'file' && isMindFileReference(fileRef) ? fileRef : item.node.refId)
}
function locateCanvasCard(nodeId: number) {
  const canvasId = activeCanvasId.value
  if (canvasId == null) return
  uiStore.pendingCanvasTarget = { canvasId, nodeId }
}

function centerOfViewport() {
  const canvas = canvasRef.value
  if (!canvas) return { x: 0, y: 0 }
  const center = canvas.viewportCenter()
  const world = canvas.screenToWorld(center.x, center.y)
  return { x: world.x - 122, y: world.y - 74 }
}
async function createCanvasNote() {
  if (activeCanvasId.value == null) return
  const { x, y } = centerOfViewport()
  await store.createCanvasNote(activeCanvasId.value, { x, y, title: t('mindUi.newNote'), color: DEFAULT_CANVAS_NOTE_COLOR })
}
async function addRef(refItem: CanvasRefItem) {
  if (activeCanvasId.value == null) return
  const { x, y } = centerOfViewport()
  if (refItem.type === 'file' && isMindFileReference(refItem.id)) {
    try { await store.addFileReferenceToCanvas(activeCanvasId.value, refItem.id, x, y) }
    catch { showAppError(t('mindUi.addFailed')) }
  } else if (refItem.type !== 'file') await store.addRefToCanvas(activeCanvasId.value, refItem.type, Number(refItem.id), x, y)
}
function onCanvasFileDragOver(event: DragEvent) {
  if (!createDroppedReference || !event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  event.dataTransfer.dropEffect = 'copy'
}

async function onCanvasFileDrop(event: DragEvent) {
  if (!createDroppedReference) return
  const files = Array.from(event.dataTransfer?.files ?? [])
  if (!files.length) return
  event.preventDefault()
  const canvasId = activeCanvasId.value
  const world = canvasRef.value?.screenToWorld(event.clientX, event.clientY)
  if (canvasId == null || !world) return
  for (const [index, file] of files.entries()) {
    try {
      const ref = await createDroppedReference(file)
      await store.addFileReferenceToCanvas(canvasId, ref.id, world.x + index * 20, world.y + index * 20)
    } catch { showAppError(t('mindUi.addFailed')) }
  }
}

async function addProjectAtCenter(projectId: number) {
  if (activeCanvasId.value == null) return
  const { x, y } = centerOfViewport()
  await store.addRefToCanvas(activeCanvasId.value, 'project', projectId, x, y)
}
/** 抽屉项目松手后先本地乐观插入一张画布卡，立刻交给抽屉克隆做落地动画——不等
 * createRefNode/addCanvasItem 这两次串行请求。接口在背后跑，成功后原地换真实数据，
 * 失败则原地摘除并提示。 */
async function addProjectAtScreen(projectId: number, center: { x: number; y: number }, size: { w: number; h: number }) {
  const canvas = canvasRef.value
  const canvasId = activeCanvasId.value
  if (!canvas || canvasId == null) return null
  const world = canvas.screenToWorld(center.x, center.y)
  const width = Number.isFinite(size.w) && size.w > 0 ? size.w : 240
  const height = Number.isFinite(size.h) && size.h > 0 ? size.h : 120
  const position = { x: world.x - width / 2, y: world.y - height / 2 }
  const { item, ready } = store.addProjectRefOptimistic(canvasId, projectId, position.x, position.y)
  ready.catch(() => showAppError(t('mindUi.addFailed')))
  await nextTick()
  const target = document.querySelector<HTMLElement>(`[data-canvas-item-id="${item.id}"]`)
  return target
}
async function onItemMoved(item: MindCanvasItem) {
  await store.bringCanvasItemToFront(item.id, item.x, item.y)
}
</script>

<style scoped>
/* background 跟 MindCanvas.vue 的 .mind-canvas 底色（#e8ebf3）保持一致——画布本身
   opacity:0 藏起来的这段时间，底下露出来的是这层背景，不跟着变黑/透出页面默认底色。 */
.canvas-page { position: fixed; inset: 0; z-index: 8; background: #e8ebf3; }
.canvas-page.is-desktop-shell {
  position: absolute;
  inset: 0;
  z-index: 1;
  overflow: hidden;
  --mind-canvas-bg: var(--glass-card-background);
}
html[data-theme='dark'] .canvas-page.is-desktop-shell {
  --mind-canvas-dot: color-mix(in srgb, var(--content-primary) 32%, transparent);
}
.canvas-page.is-desktop-shell :deep(.mind-canvas) { position: absolute; inset: 0; }
.canvas-page.is-desktop-shell :deep(.canvas-toolbar-wrap) {
  left: 50%;
  bottom: calc(var(--floating-edge) - var(--desktop-workspace-edge) - 1px);
}
.canvas-page.is-desktop-shell :deep(.canvas-drawer) {
  top: calc(50% - (var(--desktop-topbar-height) - var(--desktop-workspace-edge)) / 2);
  right: calc(var(--floating-edge) - var(--desktop-workspace-edge) - 1px);
}
/* 相机真实视角要等 restoreView() 异步跑完才定下来，之前有一帧是默认原点/1倍缩放——
   进画布/切画布时藏起来，只在相机定好之后才淡入，不让用户看到那帧过渡态。 */
.canvas-page-loading { position: absolute; inset: 52px 0 0; z-index: 5; pointer-events: none; }
.canvas-page-canvas { opacity: 0; transition: none; }
.canvas-page-canvas.canvas-page-canvas-ready { opacity: 1; transition: opacity 0.12s ease; }
</style>
