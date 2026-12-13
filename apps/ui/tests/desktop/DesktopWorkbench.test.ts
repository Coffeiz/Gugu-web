// @vitest-environment jsdom
// The retired developer workbench is replaced by the production Mind access/history ports.
// Editor confirmation behavior remains covered by mind/composables/useMindEditor.test.ts.
import { afterEach, expect, it, vi } from 'vitest'
import { desktopMindAccess as mind } from '@desktop/mind/access'
import { useDesktopMindHistory } from '@desktop/mind/useDesktopMindHistory'
const mocks = vi.hoisted(() => ({ bump: vi.fn(), notice: vi.fn() }))
vi.mock('@/stores/live', () => ({ useLiveStore: () => ({ bump: mocks.bump }) }))
vi.mock('@/composables/core/useAppToast', () => ({ showAppNotice: mocks.notice }))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
const ok = <T>(result: T) => ({ ok: true as const, result })

it('画布便签按对象契约创建，编辑保留读取的版本，保存后可重读', async () => {
  let note = { id: 11, contentMd: '# 初稿', version: 1 }
  const item = () => ({ id: 10, canvasId: 2, node: note })
  const createCanvasNote = vi.fn(async () => ok(item()))
  const updateCanvasNote = vi.fn(async (_id, fields) => {
    expect(fields.version).toBe(note.version)
    note = { ...note, ...fields, version: note.version + 1 }; return ok(note)
  })
  vi.stubGlobal('guguDesktop', { createCanvasNote, updateCanvasNote, canvasItems: async () => ok([item()]) })
  await mind.createCanvasNote(2, { contentMd: '# 初稿', x: 10, y: 20 })
  expect(createCanvasNote).toHaveBeenCalledExactlyOnceWith(2, { contentMd: '# 初稿', x: 10, y: 20 })
  await mind.updateCanvasNote(11, { version: 1, contentMd: '# 已编辑' })
  expect((await mind.listCanvasItems(2))[0].node).toMatchObject({ contentMd: '# 已编辑', version: 2 })
})

it('便签编辑带版本，冲突保留原文且向编辑器传播，不伪造保存成功', async () => {
  let note = { id: 9, contentMd: '# 原文', version: 2 }
  const updateNote = vi.fn(async (_id, fields) => {
    if (fields.version !== note.version) return { ok: false, error: { code: 'conflict', message: '版本冲突' } }
    note = { ...note, ...fields, version: note.version + 1 }; return ok(note)
  })
  vi.stubGlobal('guguDesktop', { notes: async () => ok([note]), updateNote })
  await expect(mind.updateNote(9, { version: 1, contentMd: '# 覆盖' })).rejects.toMatchObject({ code: 'conflict' })
  expect((await mind.getNote(9)).contentMd).toBe('# 原文')
  await mind.updateNote(9, { version: 2, contentMd: '# 新正文' })
  expect(await mind.getNote(9)).toMatchObject({ version: 3, contentMd: '# 新正文' })
})

it('删除后重新读取便签，撤销与重做只执行可用的历史并发布 Mind 更新', async () => {
  const note = { id: 9, contentMd: '# 保留', version: 1 }
  let deleted = false
  const undoApply = vi.fn(async () => { deleted = false; return ok({}) })
  const undoRedo = vi.fn(async () => { deleted = true; return ok({}) })
  vi.stubGlobal('guguDesktop', {
    notes: async () => ok(deleted ? [] : [note]), deleteNote: async () => { deleted = true; return ok(null) },
    undoPreview: async () => ok(deleted ? { undo: { operation_id: 'delete-note', can_undo: true } }
      : { redo: { operation_id: 'delete-note', can_redo: true } }), undoApply, undoRedo,
  })
  const history = useDesktopMindHistory()
  await mind.deleteNote(9); expect(await mind.listNotes()).toEqual([])
  await history('undo'); expect(await mind.getNote(9)).toEqual(note)
  expect(undoApply).toHaveBeenCalledWith('desktop-mind', 'delete-note', expect.any(String))
  await history('redo'); expect(await mind.listNotes()).toEqual([])
  expect(undoRedo).toHaveBeenCalledWith('desktop-mind', 'delete-note', expect.any(String))
  expect(mocks.bump.mock.calls).toEqual([['mind'], ['mind']])
})

it('画布创建、改名与删除调用当前桥契约，不可用历史不触发写入', async () => {
  const createCanvas = vi.fn(async title => ok({ id: 21, title }))
  const updateCanvas = vi.fn(async (id, fields) => ok({ id, ...fields }))
  const deleteCanvas = vi.fn(async () => ok(null))
  const undoApply = vi.fn()
  vi.stubGlobal('guguDesktop', { createCanvas, updateCanvas, deleteCanvas, undoPreview: async () => ok({ undo: null }), undoApply })
  await mind.createCanvas({ title: '计划' }); expect(createCanvas).toHaveBeenCalledExactlyOnceWith('计划')
  expect(await mind.updateCanvas(21, { title: '更新' })).toMatchObject({ id: 21, title: '更新' })
  await mind.deleteCanvas(21); expect(deleteCanvas).toHaveBeenCalledExactlyOnceWith(21)
  await useDesktopMindHistory()('undo'); expect(undoApply).not.toHaveBeenCalled(); expect(mocks.bump).not.toHaveBeenCalled()
})
