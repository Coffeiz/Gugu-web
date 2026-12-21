import { createHash, randomUUID } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { z } from 'zod'
import { CoreError, dataContext, type Fields } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import { contactChange, workspaceChange, workspaceKind } from './contract.js'
import { ClientService } from '../clients/service.js'
import { SqlClientRepository } from '../clients/repository.js'
import { applyWorkspaceRecord, listWorkspaceRecordVersions, readDesktopWorkspaceRecords } from './records.js'

const syncChange = z.union([workspaceChange, contactChange])
type WorkspaceChange = z.infer<typeof syncChange>
type WorkspaceKind = WorkspaceChange['kind']
type WorkspaceData = WorkspaceChange['data']
type WorkspaceMutation = Omit<WorkspaceChange, 'version'> & { base_version: number; mutation_id: string }

const cursorSchema = z.string().regex(/^(0|[1-9][0-9]{0,18})$/u)
const commands = z.discriminatedUnion('action', [
  z.object({ action: z.literal('status') }),
  z.object({ action: z.literal('enable-auto'), canvas: z.boolean().optional() }),
  z.object({ action: z.literal('bind-seed') }),
  z.object({ action: z.literal('disable-auto') }),
  z.object({ action: z.literal('enroll') }),
  z.object({ action: z.literal('prepare') }),
  z.object({ action: z.literal('read-pending'), offset: z.number().int().nonnegative() }),
  z.object({ action: z.literal('transfer'), offset: z.number().int().nonnegative(), chunk: z.string().max(32_000), final: z.boolean() }),
  z.object({ action: z.literal('receipt'), result: z.object({
    mutation_id: z.uuid(), status: z.enum(['applied', 'conflict', 'invalid']),
    current: syncChange.nullish(),
  }).passthrough() }),
  z.object({ action: z.literal('reject'), mutationId: z.uuid() }),
  z.object({ action: z.literal('change'), change: syncChange, cursor: cursorSchema }),
  z.object({ action: z.literal('initial-complete'), cursor: cursorSchema }),
])
type Link = {
  kind: WorkspaceKind; id?: number; generation?: string; version: number
  base: string; seenVersion?: number; rejected?: string
}
type State = {
  account: string; cursor: string; initialized: boolean; canvasEnabled?: boolean; receiveOnly?: boolean; canvasSeedOnly?: boolean; links: Record<string, Link>; pending?: WorkspaceMutation
}
type Clock = { kind: WorkspaceKind; record_id: number; generation: string; operated_at: string }

function fingerprint(data: WorkspaceData | null) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex')
}

const transfers = new WeakMap<Kysely<Database>, { account: string; contacts: boolean; text: string }>()

function pendingReply(pending?: WorkspaceMutation) {
  if (!pending) return null
  const encoded = JSON.stringify(pending)
  return encoded.length <= 32_000 ? pending : { mutation_id: pending.mutation_id, transferLength: encoded.length }
}

export async function desktopWorkspaceSync(db: Kysely<Database>, ownerId: string, input: Fields) {
  const parsed = commands.safeParse(input)
  if (!parsed.success || typeof input.account !== 'string' || input.account.length > 4096)
    throw new CoreError('invalid_request', '工作区同步请求无效')
  const command = parsed.data
  const contacts = input.contacts === true
  const table = sql.table(contacts ? 'desktop_contact_sync' : 'desktop_workspace_sync')
  const account = input.account
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  if (command.action === 'transfer') {
    const transfer = command.offset === 0 ? { account, contacts, text: '' } : transfers.get(db)
    if (!transfer || transfer.account !== account || transfer.contacts !== contacts || transfer.text.length !== command.offset ||
        transfer.text.length + command.chunk.length > 2 * 1024 * 1024) {
      transfers.delete(db)
      throw new CoreError('invalid_request', '工作区同步分段无效')
    }
    transfer.text += command.chunk
    if (!command.final) { transfers.set(db, transfer); return null }
    transfers.delete(db)
    const value = commands.safeParse(JSON.parse(transfer.text))
    if (!value.success || (value.data.action !== 'receipt' && value.data.action !== 'change'))
      throw new CoreError('invalid_request', '工作区同步分段内容无效')
    return desktopWorkspaceSync(db, ownerId, { ...value.data, contacts, account })
  }
  return db.transaction().execute(async tx => {
    const { rows: [binding] } = await sql<{ account: string }>`SELECT json_extract(state_json,'$.account') AS account
      FROM desktop_project_sync WHERE user_id=${owner}`.execute(tx)
    if (binding?.account !== account) {
      if (command.action === 'status') return { bound: false, blocked: Boolean(binding) }
      throw new CoreError('invalid_request', '工作区同步需要当前账号的资料库绑定')
    }
    const { rows: [stored] } = await sql<{ state_json: string }>`SELECT state_json
      FROM ${table} WHERE user_id=${owner}`.execute(tx)
    const state = stored ? JSON.parse(stored.state_json) as State : undefined
    const save = (value: State) => sql`INSERT INTO ${table}(user_id,state_json)
      VALUES(${owner},${JSON.stringify(value)}) ON CONFLICT(user_id)
      DO UPDATE SET state_json=excluded.state_json`.execute(tx)
    if (command.action === 'status') return {
      bound: state?.account === account, automatic: state?.account === account && !state.receiveOnly, receiveOnly: state?.receiveOnly,
      initialized: state?.initialized, cursor: state?.cursor, canvasEnabled: state?.canvasEnabled === true, canvasSeedOnly: state?.canvasSeedOnly,
      rejectedCount: Object.values(state?.links ?? {}).filter(link => link.rejected !== undefined).length,
    }
    if (state && state.account !== account) throw new CoreError('invalid_request', '同步账号与资料库不匹配')
    if (command.action === 'disable-auto') {
      if (state?.account === account) await save({ ...state, receiveOnly: true })
      return null
    }
    if (command.action === 'enable-auto' || command.action === 'bind-seed') {
      const seed = command.action === 'bind-seed'
      const canvas = seed || command.canvas
      if (!state) await save({ account, cursor: '0', initialized: false, links: {}, canvasEnabled: canvas, receiveOnly: seed, canvasSeedOnly: seed })
      else {
        const expandCanvas = canvas && !state.canvasEnabled
        const enableFullCanvas = canvas && !seed && state.canvasSeedOnly
        if (expandCanvas || enableFullCanvas || (!seed && state.receiveOnly)) {
          await save({
            ...state,
            ...(expandCanvas || enableFullCanvas ? { cursor: '0', initialized: false, canvasEnabled: true } : {}),
            receiveOnly: seed && state.receiveOnly,
            canvasSeedOnly: expandCanvas && seed ? true : canvas && !seed ? false : state.canvasSeedOnly,
          })
        }
      }
      return null
    }
    if (!state) throw new CoreError('invalid_request', '尚未开启工作区同步')
    const active = state
    const clock = async (kind: WorkspaceKind, id: number | undefined) => id === undefined ? undefined :
      kind === 'contact' ? (await sql<Clock>`SELECT 'contact' AS kind,record_id,generation,operated_at
        FROM desktop_contact_clock WHERE user_id=${owner} AND record_id=${id}`.execute(tx)).rows[0] :
      kind === 'canvas' ? (await sql<Clock>`SELECT 'canvas' AS kind,record_id,generation,operated_at
        FROM desktop_canvas_clock WHERE user_id=${owner} AND record_id=${id}`.execute(tx)).rows[0] :
        (await sql<Clock>`SELECT kind,record_id,generation,operated_at FROM desktop_workspace_clock
          WHERE user_id=${owner} AND kind=${kind} AND record_id=${id}`.execute(tx)).rows[0]
    const read = async (kind: WorkspaceKind, id: number) => {
      if (kind !== 'contact') return (await readDesktopWorkspaceRecords(tx, owner, kind, id))[0]
      const row = (await sql<{ version: number; name: string; email: string | null; phone: string | null; address: string | null; notes: string }>`
        SELECT k.revision AS version,c.name,c.email,c.phone,c.address,c.notes FROM clients c
        JOIN desktop_contact_clock k ON k.user_id=c.user_id AND k.record_id=c.id
        WHERE c.user_id=${owner} AND c.id=${id}`.execute(tx)).rows[0]
      if (!row) return undefined
      const { version, ...data } = row
      return { version, data }
    }
    const all = async () => {
      if (contacts) {
        const clocks = (await sql<Clock & { revision: number; present: number | null }>`
          SELECT 'contact' AS kind,k.*,c.id AS present FROM desktop_contact_clock k
          LEFT JOIN clients c ON c.user_id=k.user_id AND c.id=k.record_id WHERE k.user_id=${owner}`.execute(tx)).rows
        return {
          index: new Map(clocks.map(row => ['contact:' + row.record_id, row])),
          rows: new Map(clocks.filter(row => row.present !== null).map(row =>
            ['contact:' + row.record_id, { id: row.record_id, version: row.revision, deleted_at: null }])),
        }
      }
      const clocks = (await sql<Clock>`SELECT kind,record_id,generation,operated_at FROM desktop_workspace_clock
        WHERE user_id=${owner}`.execute(tx)).rows
      if (active.canvasEnabled && !active.canvasSeedOnly) clocks.push(...(await sql<Clock>`SELECT 'canvas' AS kind,record_id,generation,operated_at
        FROM desktop_canvas_clock WHERE user_id=${owner}`.execute(tx)).rows)
      const index = new Map(clocks.map(value => [value.kind + ':' + value.record_id, value]))
      const rows = new Map<string, Awaited<ReturnType<typeof listWorkspaceRecordVersions>>[number]>()
      for (const kind of workspaceKind.options) {
        if (kind === 'canvas' && (!active.canvasEnabled || active.canvasSeedOnly)) continue
        for (const row of await listWorkspaceRecordVersions(tx, owner, kind)) rows.set(kind + ':' + row.id, row)
      }
      return { index, rows }
    }
    async function apply(change: WorkspaceChange, own: boolean, reconsider = false) {
      if (contacts !== (change.kind === 'contact')) throw new CoreError('invalid_request', '同步资源不匹配')
      const link = active.links[change.sync_id]
      if (link && (change.version < link.version || (!reconsider && change.version === link.version))) return false
      const sourceClock = await clock(change.kind, link?.id)
      let id = link?.generation === sourceClock?.generation ? link?.id : undefined
      const row = id === undefined ? undefined : await read(change.kind, id)
      const snapshot = row?.data ?? null
      const samePending = reconsider && active.pending?.sync_id === change.sync_id &&
        fingerprint(active.pending.data) === fingerprint(snapshot) && sourceClock?.operated_at === active.pending.operated_at
      const preserve = !own && !samePending && link && sourceClock &&
        sourceClock.operated_at > change.operated_at && fingerprint(snapshot) !== link.base
      const changed = !own && !preserve && fingerprint(snapshot) !== fingerprint(change.data)
      if (changed && change.kind === 'contact') {
        const clients = new ClientService(new SqlClientRepository(tx, owner, 'sqlite', () => change.operated_at))
        if (change.data === null) {
          if (id !== undefined && row) await clients.delete(id)
        } else if (!row || id === undefined) id = (await clients.create(change.data)).id
        else await clients.update(id, change.data)
      } else if (changed && change.kind !== 'contact') id = await applyWorkspaceRecord(tx, 'sqlite', owner, change.kind, id, change.data, change.operated_at)
      const settled = changed && id !== undefined
        ? await read(change.kind, id) : row
      const synchronized = !own && !preserve || fingerprint(snapshot) === fingerprint(change.data)
      active.links[change.sync_id] = {
        kind: change.kind, id, generation: (await clock(change.kind, id))?.generation,
        version: change.version, base: fingerprint(change.data), seenVersion: synchronized ? (settled?.version ?? 0) : undefined,
      }
      return changed
    }
    if (command.action === 'enroll') {
      if (!state.initialized) return null
      const { index, rows } = await all()
      const known = new Set(Object.values(state.links).map(link => link.kind + ':' + link.id + ':' + (link.generation ?? '')))
      let added = false
      for (const [key, row] of rows) {
        if (row.deleted_at) continue
        const rowClock = index.get(key)
        if (known.has(key + ':' + (rowClock?.generation ?? ''))) continue
        const kind = contacts ? 'contact' : workspaceKind.parse(key.split(':', 1)[0])
        state.links[randomUUID()] = { kind, id: row.id, generation: rowClock?.generation, version: 0, base: fingerprint(null) }
        added = true
      }
      if (added) await save(state)
      return null
    }
    if (command.action === 'read-pending') {
      if (!state.pending) return null
      return JSON.stringify(state.pending).slice(command.offset, command.offset + 32_000)
    }
    if (command.action === 'prepare') {
      if (!state.initialized || state.pending) return pendingReply(state.pending)
      const { index, rows } = await all()
      let changed = false
      for (const [syncId, link] of Object.entries(state.links)) {
        if (link.kind === 'canvas' && state.canvasSeedOnly) continue
        const key = link.kind + ':' + link.id
        const latest = index.get(key)
        const match = link.generation === latest?.generation ? rows.get(key) : undefined
        const revision = Number(match?.version ?? 0)
        if (link.seenVersion === revision) continue
        const data = !match || match.deleted_at ? null : (await read(link.kind, Number(match.id)))?.data ?? null
        const hash = fingerprint(data)
        if (hash === link.base) {
          link.seenVersion = revision
          delete link.rejected
          changed = true
          continue
        }
        if (hash === link.rejected) {
          link.seenVersion = revision
          changed = true
          continue
        }
        const pending: WorkspaceMutation = {
          kind: link.kind, sync_id: syncId, base_version: link.version, mutation_id: randomUUID(),
          operated_at: latest?.operated_at ?? new Date().toISOString(), data,
        }
        if (Buffer.byteLength(JSON.stringify(pending), 'utf8') > 1024 * 1024 + 4096) {
          link.rejected = hash
          changed = true
          continue
        }
        state.pending = pending
        delete link.rejected
        await save(state)
        return pendingReply(pending)
      }
      if (changed) await save(state)
      return null
    }
    if (command.action === 'change') {
      if (command.change.kind === 'canvas' && !state.canvasEnabled)
        throw new CoreError('invalid_request', '尚未授权画布同步')
      if (BigInt(command.cursor) <= BigInt(state.cursor)) return null
      const changed = await apply(command.change, false)
      state.cursor = command.cursor
      await save(state)
      return changed
    }
    if (command.action === 'initial-complete') {
      if (command.cursor !== state.cursor) throw new CoreError('invalid_request', '初次同步游标不匹配')
      state.initialized = true
      await save(state)
      return null
    }
    const pending = state.pending
    const mutationId = command.action === 'receipt' ? command.result.mutation_id : command.mutationId
    if (!pending || mutationId !== pending.mutation_id) return null
    let changed = false
    if (command.action === 'receipt' && command.result.status === 'applied') {
      const result = syncChange.parse(command.result)
      if (result.sync_id !== pending.sync_id || result.kind !== pending.kind)
        throw new CoreError('invalid_request', '工作区同步回执不匹配')
      await apply(result, true)
    } else if (command.action === 'receipt' && command.result.current?.sync_id === pending.sync_id &&
        command.result.current.kind === pending.kind) {
      changed = await apply(command.result.current, false, true)
    } else {
      const link = state.links[pending.sync_id]
      if (link) link.rejected = fingerprint(pending.data)
    }
    delete state.pending
    await save(state)
    return changed
  })
}
