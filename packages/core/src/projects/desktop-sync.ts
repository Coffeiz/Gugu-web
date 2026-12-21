import { randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import { CoreError, dataContext, type Fields, type ProjectRecord } from '../contracts/index.js'
import { databaseTime, nowUtc, utc } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { DEFAULT_PROJECT_COLOR, PROJECT_COLOR_KEYS, projectColorKey, projectColorValue } from './colors.js'
import { setDesktopProjectDeleted } from './desktop-board.js'
import { PROJECT_TRASH_RETENTION_MS } from './project-trash.js'
import { SqlProjectRepository } from './repository.js'

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable()
const dataSchema = z.object({
  name: z.string().min(1).max(400), summary: z.string().nullable(),
  status: z.enum(['pending', 'active', 'done']), start_date: date, deadline: date,
  priority: z.enum(['low', 'medium', 'high']).nullable(), client: z.string().nullable(),
  color: z.enum(PROJECT_COLOR_KEYS).nullable(), progress: z.number().int().min(0).max(100),
  stages: z.array(z.object({
    key: z.string(), label: z.string(),
    todos: z.array(z.object({ id: z.string(), text: z.string(), done: z.boolean() })),
  })),
  current_stage: z.string().nullable(), archived: z.boolean(), done_at: z.iso.datetime().optional(),
})
const cursorSchema = z.string().regex(/^(0|[1-9][0-9]{0,18})$/u)
const idSchema = z.uuid()
const revisionSchema = z.object({
  sync_id: idSchema, version: z.number().int().positive(), operated_at: z.iso.datetime().nullish(),
}).and(z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('upsert'), data: dataSchema }),
  z.object({ operation: z.literal('delete'), data: z.null(), deleted_at: z.iso.datetime().nullish(), deleted_data: dataSchema.nullish() }),
]))
const receiptSchema = z.object({ mutation_id: idSchema }).and(z.union([
  z.object({ status: z.literal('applied') }).and(revisionSchema),
  z.object({ status: z.literal('conflict'), current: revisionSchema.nullable().optional() }),
]))
const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('bind') }),
  z.object({ action: z.literal('bind-seed') }),
  z.object({ action: z.literal('disable-auto') }),
  z.object({ action: z.literal('enable-auto') }),
  z.object({ action: z.literal('enroll') }),
  z.object({ action: z.literal('prepare') }),
  z.object({ action: z.literal('receipt'), result: receiptSchema }),
  z.object({ action: z.literal('reject'), mutationId: idSchema }),
  z.object({ action: z.literal('change'), cursor: cursorSchema, change: revisionSchema }),
  z.object({ action: z.literal('initial-complete'), cursor: cursorSchema }),
])
type Data = z.infer<typeof dataSchema>
type Revision = z.infer<typeof revisionSchema>
type Mutation = {
  mutation_id: string; sync_id: string; base_version: number
  operation: 'upsert' | 'delete'; data: Data | null; restore?: true; operated_at?: string; deleted_data?: Data
}
type Link = { id: number; version: number; base: Data | null; dirty?: boolean; deletedAt?: string; pending?: Mutation; rejected?: Data | null }
type State = {
  account: string; cursor: string; initialized: boolean; automatic?: boolean; receiveOnly?: boolean
  links: Record<string, Link>; conflictCopies: number[]
}

export function desktopProjectSyncPayload(project: ProjectRecord | null, base?: Data | null, includeDeleted = false): Data | null {
  if (!project || (project.deleted_at && !includeDeleted)) return null
  return dataSchema.parse({
    ...project, done_at: project.status === 'done' && project.done_at ? new Date(utc(project.done_at).replace(' ', 'T')).toISOString() : undefined, color: base?.color === null && project.color === DEFAULT_PROJECT_COLOR ? null : projectColorKey(project.color), stages: JSON.parse(project.stages_json),
  })
}

function localOperationTime(row: ProjectRecord | null, link?: Link) {
  const stamp = row?.deleted_at ?? row?.updated_at ?? link?.deletedAt
  return stamp ? new Date(utc(stamp).replace(' ', 'T')).toISOString() : link?.pending?.operated_at
}

function fields(data: Data): Fields {
  const { stages, color, done_at, ...rest } = data
  return { ...rest, ...(done_at ? { done_at: databaseTime(done_at, 'sqlite') } : {}), stages_json: JSON.stringify(stages), color: projectColorValue(color) ?? DEFAULT_PROJECT_COLOR }
}

export async function desktopProjectSync(db: Kysely<Database>, ownerId: string, input: Fields) {
  const parsed = actionSchema.safeParse(input)
  const identity = z.string().min(1).max(4096).safeParse(input.account)
  if (!parsed.success || !identity.success) throw new CoreError('invalid_request', '项目同步请求无效')
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  const command = parsed.data
  const account = identity.data
  return db.transaction().execute(async tx => {
    const stored = (await sql<{ state_json: string }>`SELECT state_json FROM desktop_project_sync WHERE user_id=${owner}`.execute(tx)).rows[0]
    const state = stored ? JSON.parse(stored.state_json) as State : undefined
    // 清理触发器在较旧的 SQLite 上可能将聚合结果写成 JSON 字符串。
    if (state && typeof state.conflictCopies === 'string') {
      state.conflictCopies = z.array(z.number().int().positive()).parse(JSON.parse(state.conflictCopies))
    }
    const repo = new SqlProjectRepository(tx, owner, 'sqlite', nowUtc, true)
    const save = (value: State) => sql`INSERT INTO desktop_project_sync (user_id,state_json)
      VALUES (${owner},${JSON.stringify(value)}) ON CONFLICT (user_id)
      DO UPDATE SET state_json=excluded.state_json`.execute(tx)

    if (command.action === 'status') {
      if (!state || state.account !== account) return { bound: false, blocked: Boolean(state) }
      const linked = new Set(Object.values(state.links).map(link => link.id))
      const rows = await tx.selectFrom('projects').select(['id', 'name', 'deleted_at']).where('user_id', '=', owner).orderBy('id').execute()
      return {
        bound: true, cursor: state.cursor, initialized: state.initialized, receiveOnly: state.receiveOnly,
        automatic: state.automatic === true,
        rejected: rows.filter(row => Object.values(state.links).some(link => link.id === row.id && link.rejected !== undefined))
          .map(({ id, name }) => ({ id, name })),
        conflicts: rows.filter(row => state.conflictCopies.includes(row.id) && !linked.has(row.id))
          .map(({ id, name, deleted_at }) => ({ id, name, deleted: Boolean(deleted_at) })),
      }
    }
    if (command.action === 'disable-auto') {
      if (state?.account === account) await save({ ...state, receiveOnly: true, automatic: false })
      return null
    }
    if (command.action === 'bind' || command.action === 'bind-seed' || command.action === 'enable-auto') {
      if (state && state.account !== account) throw new CoreError('invalid_request', '资料库已绑定其他账号')
      const binding = state ?? { account, cursor: '0', initialized: false, links: {}, conflictCopies: [] }
      if (command.action === 'enable-auto') await save({ ...binding, automatic: true, receiveOnly: false })
      else if (!state) await save({ ...binding, receiveOnly: command.action === 'bind-seed' })
      return null
    }
    if (!state || state.account !== account) throw new CoreError('invalid_request', '当前账号未绑定此资料库')

    const active = state
    let changed = false
    async function apply(change: Revision, ownReceipt = false, reconsider = false) {
      const link = active.links[change.sync_id]
      if (link && (change.version < link.version || (!reconsider && change.version === link.version))) return
      let row = link ? await repo.get(link.id, true) : null
      const current = desktopProjectSyncPayload(row, link?.base)
      // 上传回执只确认已提交的基线，本机在请求期间的后续操作仍会发送。
      // 拉到并发版本时，较新的本机操作保留在原项目并按新基准重发。
      const latestLocal = localOperationTime(row, link)
      const sentSameEdit = reconsider && link?.pending && latestLocal === link.pending.operated_at &&
        JSON.stringify(current) === JSON.stringify(link.pending.data)
      const keepLocal = !ownReceipt && !sentSameEdit && link && link.dirty !== false && change.operated_at && latestLocal &&
        latestLocal > change.operated_at && JSON.stringify(current) !== JSON.stringify(link.base)
      if (keepLocal) {
        active.links[change.sync_id] = { id: link.id, version: change.version, base: change.data, dirty: true, deletedAt: link.deletedAt }
        return
      }
      if (!ownReceipt && change.operation === 'upsert') {
        changed = true
        if (row?.deleted_at) {
          await setDesktopProjectDeleted(tx, owner, row.id, false, { syncRestore: true })
          row = await repo.get(row.id, true)
        }
        if (row) {
          const patch = fields(change.data)
          if (row.client === change.data.client && row.contact_id != null) delete patch.client
          await repo.update(row.id, row.version, patch)
        } else row = await repo.create({ done_at: change.data.status === 'done' ? nowUtc() : null, ...fields(change.data) })
      } else if (!ownReceipt && change.operation === 'delete') {
        const stamp = change.deleted_at ?? change.operated_at ?? undefined
        if (!link && !row && change.deleted_data && stamp && Date.parse(stamp) >= Date.now() - PROJECT_TRASH_RETENTION_MS)
          row = await repo.create(fields(change.deleted_data))
        if (row && !row.deleted_at) {
          changed = true
          await setDesktopProjectDeleted(tx, owner, row.id, true, { deletedAt: stamp })
        }
      }
      active.links[change.sync_id] = {
        id: row?.id ?? link?.id ?? 0, version: change.version, base: change.data,
        deletedAt: ownReceipt ? link?.deletedAt : undefined,
        dirty: ownReceipt && JSON.stringify(desktopProjectSyncPayload(row, change.data)) !== JSON.stringify(change.data),
      }
    }

    if (command.action === 'enroll') {
      if (!state.initialized || !state.automatic) return null
      const excluded = new Set([...Object.values(state.links).map(link => link.id), ...state.conflictCopies])
      const cutoff = databaseTime(new Date(Date.now() - PROJECT_TRASH_RETENTION_MS).toISOString(), 'sqlite')
      const rows = await tx.selectFrom('projects').select('id').where('user_id', '=', owner)
        .where(eb => eb.or([eb('deleted_at', 'is', null), eb('deleted_at', '>=', cutoff)]))
        .orderBy('id').execute()
      const candidates = rows.filter(({ id }) => !excluded.has(id))
      if (!candidates.length) return null
      for (const { id } of candidates) state.links[randomUUID()] = { id, version: 0, base: null, dirty: true }
    } else if (command.action === 'prepare') {
      if (!state.initialized) return null
      // 优先重放已落盘的请求，避免把丢失的成功回执误判成并发冲突。
      for (const link of Object.values(state.links)) {
        if (link.pending) return link.pending
      }
      let cleaned = false
      for (const [syncId, link] of Object.entries(state.links)) {
        // 清理后的链接保留云端标识，以空本地主键继续提交删除墓碑。
        const missingDoneTime = link.base?.status === 'done' && link.base.done_at === undefined
        if (link.id === 0 ? link.base === null : (link.dirty === false && !missingDoneTime)) continue
        const row = link.id === 0 ? null : await repo.get(link.id, true)
        const local = desktopProjectSyncPayload(row, link.base)
        const encoded = JSON.stringify(local)
        const initialTrash = link.version === 0 && row?.deleted_at ? desktopProjectSyncPayload(row, undefined, true) : null
        if (!initialTrash && encoded === JSON.stringify(link.base)) {
          delete link.rejected
          link.dirty = false
          cleaned = true
          continue
        }
        if (encoded === JSON.stringify(link.rejected)) {
          link.dirty = false
          cleaned = true
          continue
        }
        const mutation: Mutation = {
          mutation_id: randomUUID(), sync_id: syncId, base_version: link.version,
          operation: local ? 'upsert' : 'delete', data: local,
          operated_at: localOperationTime(row, link),
          ...(initialTrash ? { deleted_data: initialTrash } : {}),
          ...(local && !link.base && link.version > 0 ? { restore: true as const } : {}),
        }
        if (Buffer.byteLength(JSON.stringify({ mutations: [mutation] })) > 128 * 1024) {
          link.rejected = local
          link.dirty = false
          cleaned = true
          continue
        }
        delete link.rejected
        link.pending = mutation
        await save(state)
        return mutation
      }
      if (cleaned) await save(state)
      return null
    } else if (command.action === 'receipt') {
      const receipt = command.result
      const entry = Object.entries(state.links).find(([, link]) => link.pending?.mutation_id === receipt.mutation_id)
      if (!entry) return null
      const [syncId, link] = entry
      if (receipt.status === 'applied') {
        if (receipt.sync_id !== syncId || receipt.version <= link.version)
          throw new CoreError('invalid_request', '项目同步回执与请求不匹配')
        await apply(receipt, true)
      } else if (receipt.current?.sync_id === syncId && receipt.current.version >= link.version) {
        await apply(receipt.current, false, true)
      } else if (receipt.current === undefined) {
        link.rejected = link.pending!.data
        delete link.pending
      } else {
        throw new CoreError('invalid_request', '云端项目版本异常')
      }
    } else if (command.action === 'reject') {
      const link = Object.values(state.links).find(link => link.pending?.mutation_id === command.mutationId)
      if (!link?.pending) return null
      link.rejected = link.pending.data
      delete link.pending
    } else if (command.action === 'change') {
      if (BigInt(command.cursor) <= BigInt(state.cursor)) return null
      await apply(command.change)
      state.cursor = command.cursor
    } else {
      if (state.cursor !== command.cursor) throw new CoreError('invalid_request', '首次拉取游标不一致')
      state.initialized = true
    }
    await save(state)
    return changed
  })
}
