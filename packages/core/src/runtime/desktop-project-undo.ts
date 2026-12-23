import { sql } from 'kysely'
import { dataContext } from '../contracts/index.js'
import { databaseTime } from '../data/codec.js'
import { setDesktopProjectDeleted } from '../projects/desktop-board.js'
import { utc } from '../shared/timestamps.js'
import { UndoAdapterConflict, UndoAdapterUnsupported, type UndoAdapterContext, type UndoResourceAdapter } from '../undo/state-machine.js'

type Snapshot = Record<string, unknown>
type Items = Record<string, Snapshot>

/** 宿主负责在项目原目录与回收区之间搬移目录；Core 只声明方向，不感知主进程。 */
export interface DesktopProjectDirectoryPort {
  move(project: { id: number; name: string; startDate: string | null; createdAt: string; deletedAt?: string | null },
    direction: 'restore' | 'park'): Promise<void>
}

function state(value: unknown): { items?: Items; undo_versions?: Record<string, unknown> } {
  const decoded = typeof value === 'string' ? JSON.parse(value) : value
  return decoded && typeof decoded === 'object' && !Array.isArray(decoded)
    ? decoded as { items?: Items; undo_versions?: Record<string, unknown> } : {}
}

function projectTarget(row: UndoAdapterContext['row'], mode: 'undo' | 'redo') {
  if (row.action !== 'update' && row.action !== 'create' && row.action !== 'delete')
    throw new UndoAdapterUnsupported('undo.unsupported', '桌面端暂不支持此项目操作的撤销')
  const before = state(row.before_state).items ?? {}
  const afterState = state(row.after_state)
  const after = afterState.items ?? {}
  const refs = Object.keys(after)
  const projectRefs = refs.filter(ref => /^project:[1-9]\d*$/u.test(ref))
  if (projectRefs.length !== 1)
    throw new UndoAdapterUnsupported('undo.unsupported', '项目撤销记录包含桌面端不支持的资源')
  const ref = projectRefs[0]!
  // 删除会级联同批活动，快照允许带上这些引用；其它操作仍只接受单个项目。
  if (refs.some(other => other !== ref && !(row.action === 'delete' && /^event:[1-9]\d*$/u.test(other))))
    throw new UndoAdapterUnsupported('undo.unsupported', '项目撤销记录包含桌面端不支持的资源')
  const beforeRefs = Object.keys(before)
  if (beforeRefs.length !== refs.length || beforeRefs.some(other => !refs.includes(other)))
    throw new UndoAdapterUnsupported('undo.unsupported', '项目撤销记录包含桌面端不支持的资源')
  const target = mode === 'undo' ? before[ref] : after[ref]
  if (!target) throw new UndoAdapterConflict('undo.conflict', '项目撤销快照不完整')
  return { ref, id: Number(ref.slice('project:'.length)), target, expected: mode === 'undo' ? after[ref]?.version : afterState.undo_versions?.[ref] }
}

/** 删除撤销要复原同一批活动；活动版本与删除时间戳共同锁定这一批记录。 */
function deleteTarget(row: UndoAdapterContext['row'], mode: 'undo' | 'redo') {
  const { ref, id, expected } = projectTarget(row, mode)
  const afterState = state(row.after_state)
  const after = afterState.items ?? {}
  const stamp = typeof after[ref]?.deleted_at === 'string' ? after[ref]!.deleted_at as string : ''
  const events = Object.entries(after)
    .filter(([key]) => /^event:[1-9]\d*$/u.test(key))
    .map(([key, snapshot]) => ({
      id: Number(key.slice('event:'.length)),
      version: Number(mode === 'undo' ? snapshot.version : (afterState.undo_versions?.[key] ?? snapshot.version)),
      deletedAt: mode === 'undo' ? stamp : null,
    }))
  return { ref, id, expected, stamp, events }
}

async function updateProjectFields(tx: UndoAdapterContext['tx'], owner: string, id: number, target: Snapshot, now: string) {
  const fields: Record<string, unknown> = {}
  const mappings: Readonly<Record<string, string>> = {
    name: 'name', summary: 'summary', client: 'contact_name', contact_id: 'contact_id', status: 'status',
    start_date: 'start_date', deadline: 'deadline', color: 'color', progress: 'progress',
    current_stage: 'current_stage', priority: 'priority', archived: 'archived', done_at: 'done_at', deleted_at: 'deleted_at',
  }
  for (const [source, destination] of Object.entries(mappings))
    if (source in target) fields[destination] = target[source]
  if ('archived' in fields) fields.archived = fields.archived ? 1 : 0
  if ('stages' in target) fields.stages_json = JSON.stringify(target.stages ?? [])
  fields.updated_at = now
  fields.version = sql<number>`version + 1`
  return tx.updateTable('projects').set(fields as never)
    .where('user_id', '=', owner).where('id', '=', id).returning(['version']).executeTakeFirst()
}

async function updateProjectCreation(tx: UndoAdapterContext['tx'], owner: string, id: number, mode: 'undo' | 'redo', now: string) {
  if (mode === 'undo') {
    const activeEvent = await tx.selectFrom('calendar_events').select('id')
      .where('user_id', '=', owner).where('project_id', '=', id).where('deleted_at', 'is', null).executeTakeFirst()
    if (activeEvent) throw new UndoAdapterUnsupported('undo.unsupported', '该项目已有日历活动，暂不能撤销创建')
  }
  return tx.updateTable('projects').set({
    deleted_at: mode === 'undo' ? now : null,
    updated_at: now,
    version: sql<number>`version + 1`,
  }).where('user_id', '=', owner).where('id', '=', id).returning(['version']).executeTakeFirst()
}

/** 删除撤销：先搬回项目目录，再恢复项目与同批活动；数据库失败时把目录搬回原处。 */
async function applyProjectDelete(
  tx: UndoAdapterContext['tx'], owner: string, row: UndoAdapterContext['row'], mode: 'undo' | 'redo',
  directory: DesktopProjectDirectoryPort | undefined,
  externalCompensation = false,
) {
  if (!directory) throw new UndoAdapterUnsupported('undo.unsupported', '桌面端项目删除撤销需要宿主恢复项目目录')
  const { ref, id, expected, stamp, events } = deleteTarget(row, mode)
  const current = await tx.selectFrom('projects').selectAll().where('user_id', '=', owner).where('id', '=', id).executeTakeFirst()
  if (!current) throw new UndoAdapterConflict('undo.conflict', '项目不存在，无法安全撤销')
  if (Number(current.version || 1) !== Number(expected ?? -1))
    throw new UndoAdapterConflict('undo.conflict', '项目已被其他操作修改，无法安全撤销')
  if (mode === 'undo' && String(current.deleted_at ?? '') !== stamp)
    throw new UndoAdapterConflict('undo.conflict', '项目删除状态已变化，无法安全撤销')
  const rows = await tx.selectFrom('calendar_events').select(['id', 'version', 'deleted_at'])
    .where('user_id', '=', owner).where('project_id', '=', id).execute()
  const batchEventIds = new Set(events.map(event => event.id))
  if (mode === 'redo' && rows.some(item => item.deleted_at === null && !batchEventIds.has(Number(item.id))))
    throw new UndoAdapterConflict('undo.conflict', '项目在撤销后新增了日历活动，无法安全重做删除')
  for (const event of events) {
    const item = rows.find(row => Number(row.id) === event.id)
    if (!item) throw new UndoAdapterConflict('undo.conflict', '项目活动已不存在，无法安全撤销')
    if (Number(item.version || 1) !== Number(event.version))
      throw new UndoAdapterConflict('undo.conflict', '项目活动已被其他操作修改，无法安全撤销')
    if (String(item.deleted_at ?? '') !== String(event.deletedAt ?? ''))
      throw new UndoAdapterConflict('undo.conflict', '项目活动删除状态已变化，无法安全撤销')
  }
  const metadata = {
    id, name: String(current.name), startDate: current.start_date ?? null,
    createdAt: utc(String(current.created_at)).slice(0, 10),
    deletedAt: current.deleted_at ?? null,
  }
  await directory.move(metadata, mode === 'undo' ? 'restore' : 'park')
  try {
    const project = mode === 'undo'
      ? await setDesktopProjectDeleted(tx, owner, id, false, { syncRestore: true })
      : await setDesktopProjectDeleted(tx, owner, id, true)
    const versions: Record<string, number> = { [ref]: Number(project.version) }
    for (const event of events) versions[`event:${event.id}`] = event.version + 1
    let nextAfterState: Record<string, unknown> | undefined
    if (mode === 'redo') {
      // 重做会产生新的版本与 deleted_at；通过适配器返回值交给状态机统一持久化，供下一次撤销精确校验。
      const afterState = state(row.after_state)
      const items: Items = { ...(afterState.items ?? {}) }
      const nextStamp = String(project.deleted_at ?? '')
      if (items[ref]) items[ref] = { ...items[ref], version: Number(project.version), deleted_at: nextStamp }
      for (const event of events) {
        const key = `event:${event.id}`
        if (items[key]) items[key] = { ...items[key], version: event.version + 1, deleted_at: nextStamp }
      }
      nextAfterState = { ...afterState, items }
    }
    return {
      versions,
      ...(nextAfterState ? { afterState: nextAfterState } : {}),
      events: [{
        resource: 'projects', operation: mode === 'undo' ? 'restore' : 'delete',
        entity_ids: [id], origin: `undo:${row.id}`,
      }],
    }
  } catch (error) {
    if (!externalCompensation) {
      // 独立调用（无外层事务补偿）时在此把目录搬回原处，避免留下半恢复状态。
      try { await directory.move(metadata, mode === 'undo' ? 'park' : 'restore') }
      catch { throw new UndoAdapterConflict('undo.conflict', '项目目录恢复失败，数据库已回滚，请检查项目目录') }
    }
    if (error instanceof UndoAdapterConflict || error instanceof UndoAdapterUnsupported) throw error
    // 底层异常可能含数据库细节，不进入用户可见结果。
    throw new UndoAdapterConflict('undo.conflict', '项目撤销未生效，数据库已回滚')
  }
}

/** 桌面项目目录以 ID 固定定位；只恢复纯项目快照，不触碰 Web 文件库或本地目录。 */
export function createDesktopProjectUndoAdapter(options: {
  directory?: DesktopProjectDirectoryPort
  /** 为 true 时由外层事务作用域统一负责目录反向补偿，覆盖 undo_operations 更新、回执写入与 COMMIT。 */
  externalCompensation?: boolean
} = {}): UndoResourceAdapter {
  return {
    async apply({ tx, owner: rawOwner, row, mode }: UndoAdapterContext) {
      const owner = dataContext(rawOwner).ownerId.replaceAll('-', '')
      if (row.action === 'delete') return applyProjectDelete(tx, owner, row, mode, options.directory, options.externalCompensation)
      const { ref, id, target, expected } = projectTarget(row, mode)
      const current = await tx.selectFrom('projects').selectAll().where('user_id', '=', owner).where('id', '=', id).executeTakeFirst()
      if (!current) throw new UndoAdapterConflict('undo.conflict', '项目不存在，无法安全撤销')
      if (Number(current.version || 1) !== Number(expected ?? -1))
        throw new UndoAdapterConflict('undo.conflict', '项目已被其他操作修改，无法安全撤销')
      const now = databaseTime(new Date().toISOString(), 'sqlite')
      const updated = row.action === 'create'
        ? await updateProjectCreation(tx, owner, id, mode, now)
        : await updateProjectFields(tx, owner, id, target, now)
      if (!updated) throw new UndoAdapterConflict('undo.conflict', '项目已被其他操作修改，无法安全撤销')
      return { versions: { [ref]: Number(updated.version) }, events: [{
        resource: 'projects', operation: row.action === 'create' && mode === 'undo' ? 'delete' : 'update',
        entity_ids: [id], origin: `undo:${row.id}`,
      }] }
    },
  }
}
