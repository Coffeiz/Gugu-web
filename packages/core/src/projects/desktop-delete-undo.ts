import { CoreError } from '../contracts/index.js'
import type { Transaction } from 'kysely'
import { recordForwardUndoOperation } from '../data/undo.js'
import type { Backend } from '../data/repositories.js'
import type { Database } from '../data/schema.js'
import { setDesktopProjectDeleted } from './desktop-board.js'

/** 桌面删除只软删项目与同批活动；目录搬移由宿主负责，快照只记录可回滚的事实。 */
export interface DesktopProjectDeleteSnapshot {
  project: { id: number; name: string; start_date: string | null; created_at: string; version: number }
  events: Array<{ id: number; version: number }>
}

export interface DesktopProjectDeleteUndoRecord {
  userId: string
  contextId: string
  resource: 'projects'
  action: 'delete'
  targetRefs: Array<{ kind: string; id: number }>
  beforeState: { items: Record<string, Record<string, unknown>> }
  afterState: { items: Record<string, Record<string, unknown>> }
  baseVersions: Record<string, { version: number }>
}

/** 读取删除前的项目与活动批次；只有活动中的记录会被级联软删。 */
export async function readDesktopProjectDeleteSnapshot(
  tx: Transaction<Database>, owner: string, id: number,
): Promise<DesktopProjectDeleteSnapshot> {
  const project = await tx.selectFrom('projects').select(['id', 'name', 'start_date', 'created_at', 'version'])
    .where('user_id', '=', owner).where('id', '=', id).executeTakeFirst()
  if (!project) throw new CoreError('not_found', '项目不存在')
  const events = await tx.selectFrom('calendar_events').select(['id', 'version'])
    .where('user_id', '=', owner).where('project_id', '=', id).where('deleted_at', 'is', null)
    .orderBy('id', 'asc').execute()
  return {
    project: {
      id: Number(project.id), name: String(project.name), start_date: project.start_date ?? null,
      created_at: String(project.created_at), version: Number(project.version || 1),
    },
    events: events.map(event => ({ id: Number(event.id), version: Number(event.version || 1) })),
  }
}

/** 删除项目并在同一事务里写入撤销快照；没有撤销上下文时不写记录。 */
export async function deleteDesktopProjectWithUndo(
  tx: Transaction<Database>, backend: Backend,
  options: { owner: string; ownerId: string; id: number; contextId: string; expectedVersion?: number },
) {
  const before = options.contextId
    ? await readDesktopProjectDeleteSnapshot(tx, options.owner, options.id) : undefined
  if (before && options.expectedVersion !== undefined && before.project.version !== options.expectedVersion)
    throw new CoreError('conflict', '项目已被其他操作修改，请重新确认')
  const project = await setDesktopProjectDeleted(tx, options.owner, options.id, true,
    options.expectedVersion !== undefined ? { expectedVersion: options.expectedVersion } : {})
  if (before) {
    await recordForwardUndoOperation(tx, backend,
      desktopProjectDeleteUndoRecord(options.ownerId, options.contextId, before, String(project.deleted_at)))
  }
  return project
}

/** 快照同时描述删除前后的版本，撤销适配器据此判断这一批记录是否仍然有效。 */
export function desktopProjectDeleteUndoRecord(
  userId: string, contextId: string, snapshot: DesktopProjectDeleteSnapshot, stamp: string,
): DesktopProjectDeleteUndoRecord {
  const project = snapshot.project
  const before: Record<string, Record<string, unknown>> = {
    [`project:${project.id}`]: {
      id: project.id, name: project.name, start_date: project.start_date, created_at: project.created_at,
      version: project.version, deleted_at: null,
    },
  }
  const after: Record<string, Record<string, unknown>> = {
    [`project:${project.id}`]: {
      id: project.id, name: project.name, start_date: project.start_date, created_at: project.created_at,
      version: project.version + 1, deleted_at: stamp,
    },
  }
  for (const event of snapshot.events) {
    before[`event:${event.id}`] = { id: event.id, project_id: project.id, version: event.version, deleted_at: null }
    after[`event:${event.id}`] = { id: event.id, project_id: project.id, version: event.version + 1, deleted_at: stamp }
  }
  return {
    userId, contextId, resource: 'projects', action: 'delete',
    targetRefs: Object.keys(after).map(ref => {
      const [kind, id] = ref.split(':')
      return { kind: kind!, id: Number(id) }
    }),
    beforeState: { items: before },
    afterState: { items: after },
    baseVersions: Object.fromEntries(
      Object.entries(before).map(([ref, value]) => [ref, { version: Number(value.version) }]),
    ),
  }
}
