import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { Kysely } from 'kysely'
import { projectRecord, utc, uuid } from '../data/codec.js'
import type { Database } from '../data/schema.js'
import { desktopProjectSyncPayload } from '../projects/desktop-sync.js'
import { readDesktopWorkspaceRecords } from './records.js'
import type { WorkspaceKind } from './contract.js'

function stableUuid(input: unknown) {
  const bytes = createHash('sha256').update(JSON.stringify(input)).digest().subarray(0, 16)
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6)
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8)
  return uuid(bytes.toString('hex'))
}

/** 从隔离的本地工作区快照生成现有同步协议接受的新建操作。 */
export async function exportLocalWorkspaceSeed(db: Kysely<Database>, ownerId: string, destination: string, path: string, signal: AbortSignal) {
  const owner = ownerId.replaceAll('-', '')
  type Kind = 'project' | WorkspaceKind
  type RecordIdentity = { id: number | bigint; created_at: string | Date }
  const kinds = ['calendar', 'note', 'canvas'] as const
  const identifiers = new Map<string, string>()

  const identity = (kind: Kind, record: RecordIdentity) => {
    const id = Number(record.id)
    const created = utc(record.created_at)
    const syncId = stableUuid(['workspace-local-seed-v1', owner, destination, kind, id, created])
    identifiers.set(kind + ':' + id, syncId)
    return { id, syncId, operatedAt: new Date(created.replace(' ', 'T')).toISOString() }
  }
  const encode = (kind: 'project' | 'event' | 'note', id: number) =>
    identifiers.get((kind === 'event' ? 'calendar' : kind) + ':' + id) ?? null

  function line(kind: Kind, syncId: string, operatedAt: string, payload: unknown) {
    const request = { sync_id: syncId, base_version: 0, operated_at: operatedAt, data: payload,
      ...(kind === 'project' ? { operation: 'upsert' } : { kind }) }
    const mutation = { ...request, mutation_id: stableUuid(request) }
    return JSON.stringify({ resource: kind === 'project' ? 'projects' : 'workspace', mutation }) + '\n'
  }

  async function* records() {
    for await (const row of db.selectFrom('projects').selectAll().where('user_id', '=', owner)
      .where('deleted_at', 'is', null).orderBy('id').stream()) {
      signal.throwIfAborted()
      const { syncId, operatedAt } = identity('project', row)
      yield line('project', syncId, operatedAt, desktopProjectSyncPayload(projectRecord(row)))
    }
    const selectors = {
      calendar: (after: number) => db.selectFrom('calendar_events').select(['id', 'created_at']).where('user_id', '=', owner)
        .where('deleted_at', 'is', null).where('id', '>', after).orderBy('id').limit(100).execute(),
      note: (after: number) => db.selectFrom('mind_nodes').select(['id', 'created_at']).where('user_id', '=', owner)
        .where('kind', '=', 'note').where('deleted_at', 'is', null).where('id', '>', after).orderBy('id').limit(100).execute(),
      canvas: (after: number) => db.selectFrom('mind_maps').select(['id', 'created_at']).where('user_id', '=', owner)
        .where('deleted_at', 'is', null).where('id', '>', after).orderBy('id').limit(100).execute(),
    }
    for (const kind of kinds) {
      // 读取有限行后再查询快照，避免 SQLite 单连接驱动持有游标时等待同一连接。
      let after = 0
      for (;;) {
        const rows = await selectors[kind](after)
        for (const row of rows) {
          signal.throwIfAborted()
          const { id, syncId, operatedAt } = identity(kind, row)
          after = id
          const [record] = await readDesktopWorkspaceRecords(db, owner, kind, id, encode)
          if (record?.data) yield line(kind, syncId, operatedAt, record.data)
        }
        if (rows.length < 100) break
      }
    }
  }
  await pipeline(Readable.from(records()), createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal })
}
