import { useMindAccess } from '@/services/mindAccess'
import { useSearchAccess } from '@/services/searchAccess'
/**
 * 思维面板 store（P1：只管「笔记」这一半）。
 *
 * 时间流按 capturedAt 倒序——补录昨天的想法要落回它「发生」的那天，不能因为刚写就排最前，
 * 所以本地插入/改动后一律重排，不假设「新写的就在最前面」。
 *
 * 便签更新走乐观锁：请求带 version，后端版本对不上回 409。这里把 409 单独抛成
 * `MindConflictError`，调用方（编辑器）据此提示「已被其他端修改」并重新拉取。
 */
import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import {
  type MindCanvas, type MindCanvasItem, type MindCanvasNoteCreate, type MindNote, type MindNoteCreate,
  type MindNoteUpdate, type MindRelation,
} from '@/services/api'
import { mindReferenceLabels } from '@/utils/mindReferences'
import { localDayKey, parseUtc } from '@/utils/dateAttribution'
import type { RelationAnchorSides } from '@/composables/mind/useMindCanvas'
import { useLiveStore } from '@/stores/live'
import type { LiveEventPayload } from '@/types/live-events'
import { isMindLandingActive, onMindLandingSettled } from '@/interaction/runtime/canvas'
import { getAccountBoundaryEpoch } from '@/utils/accountBoundary'
import { InteractionSync } from '@/interaction/sync/InteractionSync'
import { canvasLocalItemsForLoad, reconcileCanvasItems } from '@/interaction/sync/InteractionSyncReconciler'
import type { InteractionMutation } from '@/interaction/sync/InteractionSyncState'
import { InteractionSyncEventQueue } from '@/interaction/sync/InteractionSyncEventQueue'

export class MindConflictError extends Error {
  constructor() { super('便签已被其他端修改') }
}

/** 按归属日期倒序；同一天按实际写入时间倒序，最后用 id 兜底。 */
function byCapturedDesc(a: MindNote, b: MindNote): number {
  const aDay = localDayKey(parseUtc(a.capturedAt))
  const bDay = localDayKey(parseUtc(b.capturedAt))
  if (aDay !== bDay) return aDay < bDay ? 1 : -1
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1
  return b.id - a.id
}

/** API 列表是关系实体的边界；同一 id 只允许进入前端一次，避免 SVG TransitionGroup 收到重复 key。 */
export function normalizeCanvasRelations(relations: MindRelation[]): MindRelation[] {
  const seen = new Set<number>()
  return relations.filter(relation => {
    if (seen.has(relation.id)) return false
    seen.add(relation.id)
    return true
  })
}

let optimisticSeq = 0
let optimisticRelationSeq = 0

export const useMindStore = defineStore('mind', () => {
  const mindApi = useMindAccess()
  const notes   = ref<MindNote[]>([])
  const loading = ref(false)
  const loaded  = ref(false)
  const loadingMore = ref(false)
  const hasMore = ref(true)
  let loadedNoteRows = 0
  const pagedNoteIds = new Set<number>()
  const filterQ = ref('')   // 胶囊条的便签筛选（客户端过滤已加载的便签）
  const languageFilterIds = ref<Set<number> | null>(null)
  let languageFilterSeq = 0
  const jumpTarget = ref('')   // 顶部日历选中的日期：跨 index.vue/NotesView.vue 传递跳转意图
  const canvases = ref<MindCanvas[]>([])
  const canvasesLoaded = ref(false)
  const canvasLoading = ref(false)
  const activeCanvasId = ref<number | null>(null)
  const canvasItems = ref<MindCanvasItem[]>([])
  const canvasRelations = ref<MindRelation[]>([])
  let canvasLoadSeq = 0
  const pendingCanvasLoads = new Map<number, number>()
  let foregroundCanvasLoadId: number | null = null
  const invalidatedCanvasLoads = new Set<number>()
  const pendingCanvasDeletes = new Set<number>()
  // 删除请求与实时刷新可能交错；在服务端确认前后都暂时保留墓碑，避免旧列表响应把已删画布写回来。
  const locallyDeletedCanvasIds = new Set<number>()
  const canvasDataSaves = new Map<number, Promise<void>>()
  const canvasZSaves = new Map<number, Promise<void>>()
  // 抽屉→画布先创建负 id placeholder。regrab 可能发生在 createRefNode/addCanvasItem 完成前，
  // 此时不能拿负 id 调后端；只保留前端最新位置/取消意图，等真实 item id 到手后一次性交接。
  const pendingProjectRefCreates = new Map<number, InteractionMutation & { clientKey: string; cancelled: boolean }>()
  let pendingMindRefresh = false

  function refreshMindFromLiveEvent() {
    if (loaded.value) fetchNotes()
    if (canvasesLoaded.value) fetchCanvases()
    if (activeCanvasId.value != null) loadCanvas(activeCanvasId.value, { priority: 'background' })
  }

  function requestMindRefresh() {
    if (isMindLandingActive()) {
      pendingMindRefresh = true
      return
    }
    refreshMindFromLiveEvent()
  }

  onMindLandingSettled(() => {
    if (!pendingMindRefresh) return
    pendingMindRefresh = false
    refreshMindFromLiveEvent()
  })

  /** 时间流：按 capturedAt 分组成「一天一组」，供 NoteTimeline 渲染；筛选词命中正文才留 */
  const timeline = computed(() => {
    const q = filterQ.value.trim().toLowerCase()
    const pool = q
      ? notes.value.filter(n => {
        const original = `${mindReferenceLabels(n.title ?? '')} ${mindReferenceLabels(n.contentMd)}`.toLowerCase()
        return original.includes(q) || !!languageFilterIds.value?.has(n.id)
      })
      : notes.value
    const groups: { date: string; items: MindNote[] }[] = []
    // notes 始终由 store 按 capturedAt 保持有序；筛选只过滤，不再为每次输入复制并排序整份列表。
    for (const n of pool) {
      const date = localDayKey(parseUtc(n.capturedAt))   // 按用户本地日分组（不是 UTC 日，否则跨午夜错一天）
      const last = groups[groups.length - 1]
      if (last && last.date === date) last.items.push(n)
      else groups.push({ date, items: [n] })
    }
    return groups
  })

  const searchAccess = useSearchAccess()

  watch(filterQ, (value, _oldValue, onCleanup) => {
    const query = value.trim()
    const seq = ++languageFilterSeq
    languageFilterIds.value = null
    if (!searchAccess || !query || !/^[a-zA-Z]+(?:\s+[a-zA-Z]+)*$/.test(query)) return

    const controller = new AbortController()
    onCleanup(() => controller.abort())
    const timer = setTimeout(async () => {
      try {
        const response = await searchAccess.queryNotes(query, controller.signal)
        if (seq !== languageFilterSeq) return
        const noteGroup = response.groups?.find(group => group.type === 'note')
        languageFilterIds.value = new Set(
          (noteGroup?.items || []).map(item => item.id).filter((id): id is number => typeof id === 'number'),
        )
      } catch (error) {
        if ((error as { name?: string })?.name !== 'AbortError' && seq === languageFilterSeq) {
          languageFilterIds.value = new Set()
        }
      }
    }, 120)
    onCleanup(() => clearTimeout(timer))
  })

  const NOTE_PAGE_SIZE = 100

  async function fetchNotes() {
    loading.value = true
    const requestEpoch = getAccountBoundaryEpoch()
    try {
      const firstPage = await mindApi.listNotes(NOTE_PAGE_SIZE, 0)
      if (requestEpoch !== getAccountBoundaryEpoch()) return
      const retainedTargets = notes.value.filter(note => !pagedNoteIds.has(note.id))
      pagedNoteIds.clear()
      for (const note of firstPage) pagedNoteIds.add(note.id)
      loadedNoteRows = firstPage.length
      notes.value = [...new Map([...retainedTargets, ...firstPage].map(note => [note.id, note])).values()].sort(byCapturedDesc)
      hasMore.value = firstPage.length === NOTE_PAGE_SIZE
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  async function fetchNoteById(id: number) {
    const cached = notes.value.find(note => note.id === id)
    if (cached) return cached
    const requestEpoch = getAccountBoundaryEpoch()
    const note = await mindApi.getNote(id)
    if (requestEpoch !== getAccountBoundaryEpoch()) return null
    const existing = notes.value.find(item => item.id === note.id)
    if (existing) return existing
    notes.value = [...notes.value, note].sort(byCapturedDesc)
    return note
  }

  function resetAccountState() {
    notes.value = []
    loadedNoteRows = 0
    pagedNoteIds.clear()
    canvases.value = []
    canvasItems.value = []
    canvasRelations.value = []
    loaded.value = false
    canvasesLoaded.value = false
    activeCanvasId.value = null
    filterQ.value = ''
    languageFilterIds.value = null
    languageFilterSeq += 1
    jumpTarget.value = ''
    canvasLoadSeq += 1
    pendingCanvasLoads.clear()
    foregroundCanvasLoadId = null
    invalidatedCanvasLoads.clear()
    pendingCanvasDeletes.clear()
    locallyDeletedCanvasIds.clear()
    pendingProjectRefCreates.clear()
    InteractionSync.reset()
    pendingMindRefresh = false
  }

  /** 时间轴向左（更早日期）滚动到边缘时追加下一页，已加载的卡片不重建。 */
  async function loadMoreNotes() {
    if (!loaded.value || loading.value || loadingMore.value || !hasMore.value) return
    loadingMore.value = true
    try {
      const page = await mindApi.listNotes(NOTE_PAGE_SIZE, loadedNoteRows)
      loadedNoteRows += page.length
      for (const note of page) pagedNoteIds.add(note.id)
      if (page.length) notes.value = [...new Map([...notes.value, ...page].map(note => [note.id, note])).values()].sort(byCapturedDesc)
      hasMore.value = page.length === NOTE_PAGE_SIZE
    } finally {
      loadingMore.value = false
    }
  }

  async function createNote(data: MindNoteCreate): Promise<MindNote> {
    const created = await mindApi.createNote(data)
    if (loaded.value) {
      loadedNoteRows += 1
      pagedNoteIds.add(created.id)
    }
    notes.value = [created, ...notes.value].sort(byCapturedDesc)
    return created
  }

  async function updateNote(id: number, data: MindNoteUpdate): Promise<MindNote> {
    // 乐观更新：改动先立刻摆进本地列表用于显示，不等网络往返——不然编辑完一关卡片，
    // 只读态会先用回旧内容闪一下、等 PATCH 落地才变新内容，观感上不像"乐观保存"。
    // 特意不碰 version：那是下一次乐观锁请求要带的值，得等服务端真的确认过才能往前挪，
    // 否则两次编辑离得很近时，后一次会拿着"还没被服务端确认过"的 version 去比对，
    // 平白撞出本不该有的 409（对不齐锁版本 ≠ 真的有冲突）。
    const optimisticIdx = notes.value.findIndex(n => n.id === id)
    const previous = optimisticIdx !== -1 ? { ...notes.value[optimisticIdx] } : null
    return InteractionSync.execute({
      scope: 'mind.note.update',
      entityKey: `mind-note:${id}`,
      apply: () => {
        if (optimisticIdx !== -1) notes.value[optimisticIdx] = { ...notes.value[optimisticIdx], ...data }
      },
      rollback: () => {
        if (previous && optimisticIdx !== -1) notes.value[optimisticIdx] = previous
      },
      request: async mutation => {
        try {
          return await mindApi.updateNote(id, data, { mutationId: mutation.mutationId })
        } catch (e: any) {
          if (e?.status === 409) throw new MindConflictError()
          throw e
        }
      },
      onCommit: updated => {
        const i = notes.value.findIndex(n => n.id === id)
        if (i !== -1) notes.value[i] = updated
        notes.value = [...notes.value].sort(byCapturedDesc)
      },
    })
  }

  /** 软删：后端只写 deleted_at（墓碑），这里从列表里摘掉即可 */
  async function deleteNote(id: number) {
    await mindApi.deleteNote(id)
    if (pagedNoteIds.delete(id)) loadedNoteRows = Math.max(0, loadedNoteRows - 1)
    notes.value = notes.value.filter(n => n.id !== id)
  }

  async function fetchCanvases() {
    canvasLoading.value = true
    const requestEpoch = getAccountBoundaryEpoch()
    try {
      const nextCanvases = await mindApi.listCanvases()
      if (requestEpoch !== getAccountBoundaryEpoch()) return
      canvases.value = nextCanvases.filter(canvas => !locallyDeletedCanvasIds.has(canvas.id))
      if (activeCanvasId.value != null && !nextCanvases.some(canvas => canvas.id === activeCanvasId.value)) {
        activeCanvasId.value = null
        canvasItems.value = []
        canvasRelations.value = []
      }
      canvasesLoaded.value = true
    } finally {
      canvasLoading.value = false
    }
  }

  async function createCanvas(title = '未命名画布') {
    const canvas = await mindApi.createCanvas({ title })
    locallyDeletedCanvasIds.delete(canvas.id)
    // 创建接口响应可能晚于实时 create 事件到达；实时事件已经插入同一条记录时，
    // 只替换现有项，不能再次 prepend，否则列表会出现两个相同 id 的卡片。
    const existingIndex = canvases.value.findIndex(item => item.id === canvas.id)
    if (existingIndex >= 0) canvases.value.splice(existingIndex, 1, canvas)
    else canvases.value = [canvas, ...canvases.value]
    return canvas
  }

  async function renameCanvas(id: number, title: string) {
    const updated = await mindApi.updateCanvas(id, { title })
    const index = canvases.value.findIndex(canvas => canvas.id === id)
    if (index !== -1) canvases.value[index] = updated
    return updated
  }

  async function deleteCanvas(id: number) {
    if (pendingCanvasDeletes.has(id)) return
    pendingCanvasDeletes.add(id)
    locallyDeletedCanvasIds.add(id)
    // 删除请求一发出就让该画布的 pending load 失效，避免「open → delete → load response」
    // 的旧响应把已经从列表移除的画布重新写成 active。
    invalidatedCanvasLoads.add(id)
    pendingCanvasLoads.delete(id)
    try {
      await mindApi.deleteCanvas(id)
    } catch (error) {
      invalidatedCanvasLoads.delete(id)
      pendingCanvasDeletes.delete(id)
      locallyDeletedCanvasIds.delete(id)
      throw error
    }
    canvases.value = canvases.value.filter(canvas => canvas.id !== id)
    invalidatedCanvasLoads.delete(id)
    // 删的正好是当前打开这张——清空本地视图状态，CanvasView.vue 的 ensureCanvas() 会在
    // 路由跳到别的画布 id 后自然重新 loadCanvas；这里不主动切换，留给调用方决定切去哪张
    // （比如优先切到列表里剩下的第一张，没有了就新建一张）。
    if (activeCanvasId.value === id) {
      activeCanvasId.value = null
      canvasItems.value = []
      canvasRelations.value = []
    }
    pendingCanvasDeletes.delete(id)
  }

  async function deleteCanvases(ids: number[]) {
    const uniqueIds = [...new Set(ids)]
    if (!uniqueIds.length) return
    uniqueIds.forEach(id => locallyDeletedCanvasIds.add(id))
    try {
      await Promise.all(uniqueIds.map(id => mindApi.deleteCanvas(id)))
    } catch (error) {
      uniqueIds.forEach(id => locallyDeletedCanvasIds.delete(id))
      throw error
    }
    const removed = new Set(uniqueIds)
    canvases.value = canvases.value.filter(canvas => !removed.has(canvas.id))
    if (activeCanvasId.value != null && removed.has(activeCanvasId.value)) {
      activeCanvasId.value = null
      canvasItems.value = []
      canvasRelations.value = []
    }
  }

  async function loadCanvas(id: number, options: { priority?: 'foreground' | 'background' } = {}) {
    const priority = options.priority ?? 'foreground'
    // 实时事件触发的后台刷新不能抢占用户刚发起的创建/切换，否则会把新画布的加载请求
    // 判定为过期，并把界面留在旧画布上。
    if (priority === 'background' && foregroundCanvasLoadId != null) return false
    const requestSeq = ++canvasLoadSeq
    pendingCanvasLoads.set(id, requestSeq)
    if (priority === 'foreground') foregroundCanvasLoadId = id
    try {
      const [items, relations] = await Promise.all([
        mindApi.listCanvasItems(id),
        mindApi.listCanvasRelations(id),
      ])
      const isCurrentRequest = pendingCanvasLoads.get(id) === requestSeq
      const stillExists = canvases.value.some(canvas => canvas.id === id)
      if (!isCurrentRequest || requestSeq !== canvasLoadSeq || invalidatedCanvasLoads.has(id) || !stillExists) return false
      const previousCanvasId = activeCanvasId.value
      const localItems = canvasLocalItemsForLoad(previousCanvasId, id, canvasItems.value)
      activeCanvasId.value = id
      const pending = InteractionSync.pending().filter(mutation => mutation.entityKey.startsWith(`canvas:${id}:`))
      const reconciled = reconcileCanvasItems(items, localItems, pending)
      canvasItems.value = normalizeCanvasZ(reconciled).map(({ item, z }) => ({ ...item, z }))
      canvasRelations.value = normalizeCanvasRelations(relations)
      return true
    } catch (error) {
      // 画布可能在实时刷新、切换账号或删除竞态中已经失效；这是可恢复的状态，
      // 不能让 Promise.all 把“画布不存在”升级成未处理异常。
      const status = (error as { status?: unknown })?.status
      if (status === 404) {
        if (activeCanvasId.value === id) {
          activeCanvasId.value = null
          canvasItems.value = []
          canvasRelations.value = []
        }
        return false
      }
      throw error
    } finally {
      if (pendingCanvasLoads.get(id) === requestSeq) pendingCanvasLoads.delete(id)
      if (priority === 'foreground' && foregroundCanvasLoadId === id) foregroundCanvasLoadId = null
    }
  }

  async function addNoteToCanvas(canvasId: number, note: MindNote, x: number, y: number) {
    const item = await mindApi.addCanvasItem(canvasId, { nodeId: note.id, x, y, z: nextCanvasZ() })
    if (activeCanvasId.value !== canvasId) return item
    const index = canvasItems.value.findIndex(current => current.id === item.id)
    if (index === -1) canvasItems.value.push(item)
    else canvasItems.value[index] = item
    return item
  }

  async function addFileReferenceToCanvas(canvasId: number, fileRefId: string, x: number, y: number) {
    const item = await mindApi.addFileReferenceToCanvas(canvasId, fileRefId, { x, y, z: nextCanvasZ() })
    if (activeCanvasId.value !== canvasId) return item
    const index = canvasItems.value.findIndex(current => current.id === item.id)
    if (index === -1) canvasItems.value.push(item)
    else canvasItems.value[index] = item
    return item
  }

  async function addRefToCanvas(canvasId: number, refType: 'project' | 'event' | 'client' | 'note', refId: number, x: number, y: number) {
    const node = await mindApi.createRefNode(refType, refId)
    return addNoteToCanvas(canvasId, node, x, y)
  }

  /** 抽屉拖项目进画布专用：先本地插入一张占位卡，换取拖拽落地动画立刻有真实 DOM 可交接。
   * regrab 发生在首次落库完成前时，placeholder 继续承载最新坐标；拿到真实 id 后再把最新位置
   * 一次性 flush 到服务端。clientKey 全程不变，Runtime/Vue 都不会因 temp→real 身份切换重挂载。 */
  function addProjectRefOptimistic(canvasId: number, projectId: number, x: number, y: number) {
    const tempId = --optimisticSeq
    const clientKey = `optimistic-${tempId}`
    const mutation = InteractionSync.begin('mind.canvas.ref.create', `canvas:${canvasId}:project:${projectId}`, clientKey)
    const now = new Date().toISOString()
    const z = nextCanvasZ()
    const placeholder: MindCanvasItem = {
      id: tempId,
      clientKey,
      canvasId,
      nodeId: tempId,
      x, y, w: null, h: null, z,
      collapsed: false,
      data: {},
      node: {
        id: tempId, kind: 'ref', title: null, contentMd: '', color: null,
        capturedAt: now, version: 0, createdAt: now, updatedAt: now,
        refType: 'project', refId: projectId,
      },
      createdAt: now, updatedAt: now,
    }
    pendingProjectRefCreates.set(tempId, Object.assign(mutation, { clientKey, cancelled: false }))
    canvasItems.value.push(placeholder)

    const ready = (async () => {
      let persistedItemId: number | null = null
      try {
        const node = await mindApi.createRefNode('project', projectId, mutation)
        mutation.nodeId = node.id
        const created = await mindApi.addCanvasItem(canvasId, { nodeId: node.id, x, y, z }, mutation)
        persistedItemId = created.id
        mutation.persistedItemId = created.id
        let resolved: MindCanvasItem = { ...created, clientKey }
        let persistedX = created.x
        let persistedY = created.y

        // create 返回后仍可能连续 regrab。每次网络 flush 完都重新读取 placeholder 的最新
        // 坐标；只有服务端位置追上当前乐观位置才结束，不能把“只支持一次 regrab”写进时序假设。
        while (true) {
          const pending = pendingProjectRefCreates.get(tempId)
          const currentIndex = canvasItems.value.findIndex(current => current.clientKey === clientKey)
          if (!pending || pending.cancelled || currentIndex === -1) {
            await mindApi.removeCanvasItem(canvasId, created.id, mutation)
            canvasItems.value = canvasItems.value.filter(current => current.clientKey !== clientKey)
            pendingProjectRefCreates.delete(tempId)
            InteractionSync.cancel(mutation.mutationId)
            InteractionSync.finish(mutation.mutationId)
            return resolved
          }
          const current = canvasItems.value[currentIndex]
          if (current.x === persistedX && current.y === persistedY) break
          const targetX = current.x
          const targetY = current.y
          const moved = await mindApi.bringCanvasItemToFront(canvasId, created.id, { x: targetX, y: targetY }, mutation)
          resolved = { ...moved, clientKey }
          persistedX = targetX
          persistedY = targetY
        }

        const latestPending = pendingProjectRefCreates.get(tempId)
        const latestIndex = canvasItems.value.findIndex(item => item.clientKey === clientKey)
        if (!latestPending || latestPending.cancelled || latestIndex === -1) {
          await mindApi.removeCanvasItem(canvasId, created.id, mutation)
          canvasItems.value = canvasItems.value.filter(current => current.clientKey !== clientKey)
          pendingProjectRefCreates.delete(tempId)
          InteractionSync.cancel(mutation.mutationId)
          InteractionSync.finish(mutation.mutationId)
          return resolved
        }
        canvasItems.value[latestIndex] = resolved
        pendingProjectRefCreates.delete(tempId)
        InteractionSync.finish(mutation.mutationId)
        return resolved
      } catch (error) {
        const index = canvasItems.value.findIndex(current => current.clientKey === clientKey)
        if (index !== -1) canvasItems.value.splice(index, 1)
        pendingProjectRefCreates.delete(tempId)
        InteractionSync.finish(mutation.mutationId)
        // 创建已成功但后续最新位置 flush 失败时，不能在服务端留下一个本地已撤掉的孤儿卡。
        if (persistedItemId != null) await mindApi.removeCanvasItem(canvasId, persistedItemId).catch(() => {})
        throw error
      }
    })()

    return { item: placeholder, ready }
  }

  async function createCanvasNote(canvasId: number, data: MindCanvasNoteCreate) {
    const item = await mindApi.createCanvasNote(canvasId, { ...data, z: nextCanvasZ() })
    canvasItems.value.push(item)
    return item
  }

  async function updateCanvasNote(nodeId: number, fields: { title?: string; contentMd?: string; color?: string | null }, expectedVersion?: number) {
    const item = canvasItems.value.find(current => current.nodeId === nodeId)
    if (!item) return

    // 乐观更新：先把 fields 合并进 item.node，UI 立刻变。fields 不含 version 字段，
    // spread 合并天然不会挪 version——等 PATCH 成功再用返回值（含递增 version）整体替换，
    // 跟 updateNote 同一套策略。这样画布便签改色 / 改正文能秒级响应，不再等 100-300ms
    // 网络往返才生效（跟纯笔记路径 NotesView 一致）。
    const previous = { ...item.node }
    return InteractionSync.execute({
      scope: 'mind.canvas-note.update',
      entityKey: `mind-node:${nodeId}`,
      apply: () => { item.node = { ...item.node, ...fields } },
      rollback: () => { item.node = previous },
      request: async mutation => {
        try {
          return await mindApi.updateCanvasNote(nodeId, { ...fields, version: expectedVersion ?? previous.version }, { mutationId: mutation.mutationId })
        } catch (e: any) {
          if (e?.status === 409) throw new MindConflictError()
          throw e
        }
      },
      onCommit: updated => { item.node = updated },
    })
  }

  function normalizeCanvasZ(items: MindCanvasItem[]) {
    return items.map((item, index) => ({ item, z: (index + 1) * 1000 }))
  }

  function nextCanvasZ() {
    return (canvasItems.value.length + 1) * 1000
  }

  async function bringCanvasItemToFront(itemId: number, x: number, y: number) {
    const canvasId = activeCanvasId.value
    if (canvasId == null) return
    const before = canvasItems.value
    const ordered = normalizeCanvasZ(before)
    const target = ordered.find(entry => entry.item.id === itemId)
    if (!target) return
    const reordered = ordered
      .filter(entry => entry.item.id !== itemId)
      .concat({ item: target.item, z: ordered.length })
    canvasItems.value = reordered.map(({ item, z }) => {
      const nextX = item.id === itemId ? x : item.x
      const nextY = item.id === itemId ? y : item.y
      // 仅替换位置或层级确实变化的节点，保持其他卡片的 prop 身份稳定，避免文件卡等
      // 子组件因无关节点置顶而全部重新计算和渲染。
      if (item.x === nextX && item.y === nextY && item.z === z) return item
      return { ...item, x: nextX, y: nextY, z }
    })
    // 抽屉 placeholder 还没有服务端 id。regrab 的位置已同步写入本地，等首次 create 返回
    // 真实 id 后 addProjectRefOptimistic 会读取这里的最新 x/y 再 flush；禁止把负 id 发给 API。
    if (pendingProjectRefCreates.has(itemId)) return

    const previous = canvasZSaves.get(canvasId) ?? Promise.resolve()
    const save = previous.catch(() => undefined).then(async () => {
      try {
      const mutation = InteractionSync.begin('mind.canvas.item.move', `canvas:${canvasId}:item:${itemId}`)
      let updated: MindCanvasItem
      try {
        updated = await mindApi.bringCanvasItemToFront(canvasId, itemId, { x, y }, mutation)
      } finally {
        InteractionSync.finish(mutation.mutationId)
      }
        const currentIndex = canvasItems.value.findIndex(item => item.id === itemId)
        if (currentIndex !== -1) {
          canvasItems.value = normalizeCanvasZ(canvasItems.value).map(({ item, z }) => {
            if (item.id === itemId) return { ...item, ...updated, clientKey: item.clientKey }
            return item.z === z ? item : { ...item, z }
          })
        }
      } catch (error) {
        // 后续拖拽可能已经产生了更新，不能用旧快照覆盖更新后的本地状态。
        if (canvasZSaves.get(canvasId) === save) canvasItems.value = before
        throw error
      }
    })
    canvasZSaves.set(canvasId, save)
    try {
      await save
    } finally {
      if (canvasZSaves.get(canvasId) === save) canvasZSaves.delete(canvasId)
    }
  }

  async function updateCanvasItem(itemId: number, fields: Partial<Pick<MindCanvasItem, 'x' | 'y' | 'w' | 'h' | 'z' | 'collapsed' | 'data'>>) {
    const canvasId = activeCanvasId.value
    const index = canvasItems.value.findIndex(item => item.id === itemId)
    if (canvasId == null || index === -1) return
    const before = canvasItems.value[index]
    canvasItems.value[index] = { ...before, ...fields }
    try {
      const mutation = InteractionSync.begin('mind.canvas.item.update', `canvas:${canvasId}:item:${itemId}`)
      let updated: MindCanvasItem
      try {
        updated = await mindApi.updateCanvasItem(canvasId, itemId, fields, mutation)
      } finally {
        InteractionSync.finish(mutation.mutationId)
      }
      const currentIndex = canvasItems.value.findIndex(item => item.id === itemId)
      if (currentIndex !== -1) {
        // 抽屉来源的乐观节点以 clientKey 作为 Vue 的稳定身份。首次落库后若把服务端响应
        // 直接整体替换，会丢掉这个仅前端存在的字段，key 从 clientKey 突然切到真实 id，
        // 正在播的第二次拖拽落地动画便会重挂载、瞬移到最终本体位置。
        canvasItems.value[currentIndex] = {
          ...updated,
          clientKey: canvasItems.value[currentIndex].clientKey,
        }
      }
    } catch (error) {
      const currentIndex = canvasItems.value.findIndex(item => item.id === itemId)
      if (currentIndex !== -1) canvasItems.value[currentIndex] = before
      throw error
    }
  }

  async function removeCanvasItem(itemId: number) {
    const canvasId = activeCanvasId.value
    if (canvasId == null) return
    const mutation = InteractionSync.begin('mind.canvas.item.delete', `canvas:${canvasId}:item:${itemId}`)
    try {
      await mindApi.removeCanvasItem(canvasId, itemId, mutation)
    } finally {
      InteractionSync.finish(mutation.mutationId)
    }
    canvasItems.value = canvasItems.value.filter(item => item.id !== itemId)
    const nodeIds = new Set(canvasItems.value.map(item => item.nodeId))
    canvasRelations.value = canvasRelations.value.filter(rel => nodeIds.has(rel.srcNodeId) && nodeIds.has(rel.dstNodeId))
  }

  /** 从画布拖回抽屉：先摘本地展示项让物理克隆能吸入抽屉，删除失败再把原项和关系原样放回。 */
  function returnCanvasItemToDrawer(itemId: number) {
    const canvasId = activeCanvasId.value
    const index = canvasItems.value.findIndex(item => item.id === itemId)
    if (canvasId == null || index === -1) return Promise.resolve()
    const item = canvasItems.value[index]
    const relations = canvasRelations.value
    const pending = pendingProjectRefCreates.get(itemId)
    if (pending) pending.cancelled = true
    canvasItems.value.splice(index, 1)
    const nodeIds = new Set(canvasItems.value.map(current => current.nodeId))
    canvasRelations.value = canvasRelations.value.filter(rel => nodeIds.has(rel.srcNodeId) && nodeIds.has(rel.dstNodeId))
    // 首次 drawer→canvas 仍在落库时 regrab 回抽屉：本地移除就是最新乐观状态，不能向 API
    // 发送负 id。pending create 若随后拿到真实 id，会负责补偿删除那个真实 item。
    if (pending) return Promise.resolve()
    const mutation = InteractionSync.begin('mind.canvas.item.delete', `canvas:${canvasId}:item:${itemId}`, item.clientKey)
    return mindApi.removeCanvasItem(canvasId, itemId, mutation).then(() => {
      InteractionSync.finish(mutation.mutationId)
    }).catch(error => {
      InteractionSync.finish(mutation.mutationId)
      window.setTimeout(() => {
        if (activeCanvasId.value !== canvasId || canvasItems.value.some(current => current.id === item.id)) return
        canvasItems.value.splice(Math.min(index, canvasItems.value.length), 0, item)
        canvasRelations.value = relations
      }, 700)
      throw error
    })
  }

  async function createCanvasRelation(srcNodeId: number, dstNodeId: number, allowParallel = false) {
    const canvasId = activeCanvasId.value
    if (canvasId == null) throw new Error('当前没有打开的画布')
    const relation = await mindApi.createRelation(canvasId, srcNodeId, dstNodeId, allowParallel)
    if (!canvasRelations.value.some(current => current.id === relation.id)) canvasRelations.value.push(relation)
    return relation
  }

  function addOptimisticCanvasRelation(srcNodeId: number, dstNodeId: number): MindRelation {
    const now = new Date().toISOString()
    const relation: MindRelation = {
      id: -(++optimisticRelationSeq),
      canvasId: activeCanvasId.value,
      srcNodeId,
      dstNodeId,
      relType: 'related',
      origin: 'user',
      status: 'confirmed',
      createdAt: now,
      updatedAt: now,
    }
    canvasRelations.value.push(relation)
    return relation
  }

  function replaceOptimisticCanvasRelation(optimisticId: number, relation: MindRelation): void {
    canvasRelations.value = canvasRelations.value.filter(current => current.id !== optimisticId)
    if (!canvasRelations.value.some(current => current.id === relation.id)) canvasRelations.value.push(relation)
  }

  function rollbackOptimisticCanvasRelation(id: number): void {
    canvasRelations.value = canvasRelations.value.filter(relation => relation.id !== id)
  }

  async function removeCanvasRelation(id: number) {
    const canvasId = activeCanvasId.value
    if (canvasId == null) return
    await mindApi.deleteRelation(canvasId, id)
    canvasRelations.value = canvasRelations.value.filter(relation => relation.id !== id)
  }

  /** 画布的视图状态共用 data_json：每次只合并自己负责的键，不能让延迟保存的相机位置覆盖
   *  已冻结的关系锚点。 */
  async function updateCanvasData(id: number, patch: Record<string, unknown>) {
    const index = canvases.value.findIndex(canvas => canvas.id === id)
    if (index === -1) return
    const current = canvases.value[index]
    // 先写本地，连续的视角/关系保存都会基于最新快照合并，不会彼此丢字段。
    canvases.value[index] = { ...current, data: { ...current.data, ...patch } }
    const previous = canvasDataSaves.get(id) ?? Promise.resolve()
    const save = previous.catch(() => {}).then(async () => {
      const latestIndex = canvases.value.findIndex(canvas => canvas.id === id)
      if (latestIndex === -1) return
      // 取队列执行时的完整快照：延迟的相机保存和刚建关系的锚点无论谁先发起，最后写出的
      // 都含有两者，不会出现旧请求后到而把 relationAnchors 冲掉。
      const latest = canvases.value[latestIndex]
      const updated = await mindApi.updateCanvas(id, { data: latest.data })
      const currentIndex = canvases.value.findIndex(canvas => canvas.id === id)
      if (currentIndex !== -1) canvases.value[currentIndex] = { ...updated, data: canvases.value[currentIndex].data }
    })
    canvasDataSaves.set(id, save)
    try {
      await save
    } finally {
      if (canvasDataSaves.get(id) === save) canvasDataSaves.delete(id)
    }
  }

  /** 记住这张画布上次的平移/缩放，下次打开时回到用户离开时的视角。 */
  async function saveCanvasView(id: number, view: { x: number; y: number; scale: number; viewport?: { width: number; height: number } }) {
    await updateCanvasData(id, view)
  }

  async function saveCanvasRelationAnchors(id: number, anchors: Record<string, RelationAnchorSides>) {
    const current = canvases.value.find(canvas => canvas.id === id)
    const detached = Array.isArray(current?.data?.detachedRelationIds)
      ? current.data.detachedRelationIds.filter(value => typeof value === 'number' && !Object.prototype.hasOwnProperty.call(anchors, String(value)))
      : []
    await updateCanvasData(id, { relationAnchors: anchors, detachedRelationIds: detached })
  }

  // 实时：咕咕/IM 改了便签 → 时间流列表刷新；当前打开的画布也重拉，卡片上的笔记正文才能跟着更新
  // （画布卡片渲染的是 loadCanvas 拉回来的快照，不是 notes 数组本身，两处都要刷）。
  // 画布列表也需要同步——跨标签页创建/删除画布后，抽屉列表才能实时反映最新状态。
  const live = useLiveStore()
  const eventQueue = new InteractionSyncEventQueue()
  let handledMindRevision = -1
  function applyCanonicalEvent(event: LiveEventPayload): boolean {
    const payload = event.payload && typeof event.payload === 'object' ? event.payload as Record<string, any> : null
    const kind = payload?.kind
    const value = payload?.entity ?? payload
    if (!value || typeof value !== 'object') return false
    if (kind === 'note') {
      const note = value as MindNote
      const index = notes.value.findIndex(item => item.id === Number(event.entity_id))
      if (event.operation === 'delete') {
        if (pagedNoteIds.delete(Number(event.entity_id))) loadedNoteRows = Math.max(0, loadedNoteRows - 1)
        if (index >= 0) notes.value.splice(index, 1)
        return index >= 0
      }
      if (index >= 0) notes.value.splice(index, 1, note)
      else if (event.operation === 'create') {
        if (loaded.value) { loadedNoteRows += 1; pagedNoteIds.add(note.id) }
        notes.value = [note, ...notes.value].sort(byCapturedDesc)
      }
      else return false
      return true
    }
    if (kind === 'canvas') {
      const canvas = value as MindCanvas
      const index = canvases.value.findIndex(item => item.id === Number(event.entity_id))
      if (event.operation === 'delete') { locallyDeletedCanvasIds.add(Number(event.entity_id)); if (index >= 0) canvases.value.splice(index, 1); return index >= 0 }
      locallyDeletedCanvasIds.delete(Number(event.entity_id))
      if (index >= 0) canvases.value.splice(index, 1, canvas)
      else if (event.operation === 'create') canvases.value = [canvas, ...canvases.value]
      else return false
      return true
    }
    return false
  }
  watch(() => live.resourceEvent, (event) => {
    if (!event || event.resource !== 'mind' || !loaded.value) return
    handledMindRevision = live.rev.mind
    eventQueue.receive(event)
  })
  eventQueue.register('mind', applyCanonicalEvent, requestMindRefresh)
  watch(() => live.rev.mind, () => {
    if (live.rev.mind === handledMindRevision) return
    eventQueue.enqueue('mind')
  })

  return {
    notes, loading, loaded, loadingMore, hasMore, filterQ, jumpTarget, timeline, fetchNotes, fetchNoteById, loadMoreNotes, resetAccountState, createNote, updateNote, deleteNote,
    canvases, canvasesLoaded, canvasLoading, activeCanvasId, canvasItems, canvasRelations,
    fetchCanvases, createCanvas, renameCanvas, deleteCanvas, deleteCanvases, loadCanvas, addNoteToCanvas, updateCanvasItem,
    addRefToCanvas, addFileReferenceToCanvas, addProjectRefOptimistic, createCanvasNote, updateCanvasNote, removeCanvasItem, returnCanvasItemToDrawer, createCanvasRelation, addOptimisticCanvasRelation, replaceOptimisticCanvasRelation, rollbackOptimisticCanvasRelation, removeCanvasRelation, nextCanvasZ, bringCanvasItemToFront,
    saveCanvasView, saveCanvasRelationAnchors,
  }
})
