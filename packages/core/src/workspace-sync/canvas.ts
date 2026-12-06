import type { WorkspaceSyncSchema } from './postgres.js'
import { createHash } from 'node:crypto'
import { sql, type Kysely, type Transaction } from 'kysely'
import type { Database } from '../data/schema.js'
import { databaseTime } from '../data/codec.js'
import { parseCanvasData } from '../mind/canvas-layout.js'
import { mindNotePlainText } from '../mind/note-create.js'
import { enqueueMindRagIndex } from '../mind/rag-index-job.js'
import { portableNote, workspaceData, type CanvasSyncData } from './contract.js'

type Backend = 'postgres' | 'sqlite'
type Reference = NonNullable<CanvasSyncData['cards'][number]['reference']>
type ReferenceKind = Reference['kind']
type Mapping = { kind: ReferenceKind; id: number; sync_id: string }
type Key = { item_id: number; item_key: string }
type Edge = CanvasSyncData['edges'][number]
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const keysTable = (backend: Backend, schema: WorkspaceSyncSchema) => sql.table(backend === 'sqlite' ? 'workspace_canvas_keys' : schema + '.workspace_canvas_keys')

async function referenceIndex(db: Kysely<Database>, backend: Backend, owner: string, schema: WorkspaceSyncSchema) {
  const { rows } = backend === 'postgres' ? await sql<Mapping>`
    SELECT 'project' AS kind,project_id AS id,sync_id FROM (
      SELECT DISTINCT ON(sync_id) project_id,sync_id,operation FROM ${sql.table(schema + '.project_sync_changes')}
      WHERE owner_id=${owner} ORDER BY sync_id,version DESC
    ) p WHERE operation='upsert'
    UNION ALL
    SELECT CASE WHEN kind='calendar' THEN 'event' ELSE 'note' END,record_id,sync_id
    FROM ${sql.table(schema + '.workspace_sync_objects')} WHERE owner_id=${owner} AND data IS NOT NULL`.execute(db) :
    await sql<Mapping>`
    SELECT 'project' AS kind,CAST(json_extract(link.value,'$.id') AS integer) AS id,link.key AS sync_id
    FROM desktop_project_sync,json_each(state_json,'$.links') AS link
    WHERE user_id=${owner} AND json_extract(link.value,'$.version')>0 AND json_type(link.value,'$.base')='object'
    UNION ALL
    SELECT CASE json_extract(link.value,'$.kind') WHEN 'calendar' THEN 'event' ELSE 'note' END,
      CAST(json_extract(link.value,'$.id') AS integer),link.key
    FROM desktop_workspace_sync,json_each(state_json,'$.links') AS link
    WHERE user_id=${owner} AND json_extract(link.value,'$.kind') IN ('calendar','note')
      AND json_extract(link.value,'$.version')>0 AND json_extract(link.value,'$.id') IS NOT NULL`.execute(db)
  return {
    encode: (kind: ReferenceKind, id: number) => rows.find(row => row.kind === kind && row.id === id)?.sync_id ?? null,
    decode: (kind: ReferenceKind, syncId: string) => rows.find(row => row.kind === kind && row.sync_id === syncId)?.id,
  }
}

async function canvasKeys(db: Kysely<Database>, backend: Backend, owner: string, id: number, schema: WorkspaceSyncSchema) {
  return (await sql<Key>`SELECT item_id,item_key FROM ${keysTable(backend, schema)} WHERE owner_id=${owner} AND canvas_id=${id}`.execute(db)).rows
}

function canonicalEdge(a: string, b: string, edge: Omit<Edge, 'from' | 'to'>): Edge {
  return a < b ? { from: a, to: b, ...edge } : {
    from: b, to: a, ...edge,
    anchors: edge.anchors && { srcSide: edge.anchors.dstSide, dstSide: edge.anchors.srcSide },
  }
}

export async function readCanvasSnapshot(db: Kysely<Database>, backend: Backend, owner: string, id: number, schema: WorkspaceSyncSchema = 'gugu_saas', encodeReference?: (kind: ReferenceKind, id: number) => string | null): Promise<CanvasSyncData | null> {
  const canvas = await db.selectFrom('mind_maps').selectAll().where('user_id', '=', owner).where('id', '=', id).executeTakeFirst()
  if (!canvas || canvas.deleted_at) return null
  const keys = new Map((await canvasKeys(db, backend, owner, id, schema)).map(row => [row.item_id, row.item_key]))
  const encode = encodeReference ?? (await referenceIndex(db, backend, owner, schema)).encode
  const rows = await db.selectFrom('mind_canvas_items as i').innerJoin('mind_nodes as n', join => join
    .onRef('n.id', '=', 'i.node_id').onRef('n.user_id', '=', 'i.user_id'))
    .select(['i.id', 'i.node_id', 'i.x', 'i.y', 'i.w', 'i.h', 'i.z', 'i.collapsed',
      'n.kind', 'n.title', 'n.content_md', 'n.color', 'n.ref_type', 'n.ref_id'])
    .where('i.user_id', '=', owner).where('i.canvas_id', '=', id)
    .where('i.deleted_at', 'is', null).where('n.deleted_at', 'is', null).execute()
  const byNode = new Map<number, string>()
  const cards = rows.map(row => {
    const key = keys.get(Number(row.id)) ?? digest([owner, id, row.id].join(':')).slice(0, 32)
    byNode.set(Number(row.node_id), key)
    const kind = row.kind === 'note' ? 'note' : row.ref_type === 'project' || row.ref_type === 'event' ? row.ref_type : null
    const ref = kind && encode(kind, Number(kind === 'note' ? row.node_id : row.ref_id))
    return {
      key, title: row.title, content: portableNote(row.content_md), color: row.color,
      reference: kind && ref ? { kind, id: ref } : null,
      x: row.x, y: row.y, w: row.w, h: row.h, z: row.z, collapsed: Boolean(row.collapsed),
    }
  }).sort((a, b) => a.key.localeCompare(b.key))
  const settings = parseCanvasData(canvas.data_json)
  const anchors = settings.relationAnchors as Record<string, Edge['anchors']> | undefined
  const detached = new Set(Array.isArray(settings.detachedRelationIds) ? settings.detachedRelationIds : [])
  const relations = await db.selectFrom('mind_relations').selectAll().where('user_id', '=', owner)
    .where('canvas_id', '=', id).where('deleted_at', 'is', null).execute()
  const edges = relations.flatMap(row => {
    const from = byNode.get(Number(row.src_node_id)), to = byNode.get(Number(row.dst_node_id))
    if (!from || !to || detached.has(Number(row.id))) return []
    return [canonicalEdge(from, to, { key: row.edge_key, type: row.rel_type, note: row.note, anchors: anchors?.[row.id] ?? null })]
  }).sort((a, b) => JSON.stringify([a.from, a.to, a.type, a.key]).localeCompare(JSON.stringify([b.from, b.to, b.type, b.key])))
  const { x, y, scale } = settings
  return workspaceData.canvas.parse({
    title: canvas.title, project: canvas.project_id === null ? null : encode('project', Number(canvas.project_id)),
    view: typeof x === 'number' && typeof y === 'number' && typeof scale === 'number' && scale > 0 ? { x, y, scale } : null,
    cards, edges,
  })
}

export async function canvasIdsForNode(db: Kysely<Database>, owner: string, nodeId: number) {
  const rows = await db.selectFrom('mind_canvas_items').select('canvas_id')
    .where('user_id', '=', owner).where('node_id', '=', nodeId).where('deleted_at', 'is', null).execute()
  return rows.map(row => Number(row.canvas_id))
}

export async function applyCanvasSnapshot(tx: Transaction<Database>, backend: Backend, owner: string,
  id: number | undefined, data: CanvasSyncData | null, operatedAt: string, schema: WorkspaceSyncSchema = 'gugu_saas') {
  const now = databaseTime(operatedAt, backend)
  if (!data) {
    if (id !== undefined) {
      await tx.updateTable('mind_maps').set({ deleted_at: now, updated_at: now }).where('user_id', '=', owner).where('id', '=', id).execute()
      await enqueueMindRagIndex(tx, backend, owner, 'canvas', String(id), now, 'delete')
    }
    return id
  }
  const refs = await referenceIndex(tx, backend, owner, schema)
  const project = data.project ? refs.decode('project', data.project) : null
  if (id === undefined) {
    const created = await tx.insertInto('mind_maps').values({
      user_id: owner, title: data.title, project_id: project ?? null, data_json: '{}',
      deleted_at: null, created_at: now, updated_at: now,
    }).returning('id').executeTakeFirstOrThrow()
    id = Number(created.id)
  }
  const canvasId = id
  const canvas = await tx.selectFrom('mind_maps').select('data_json').where('user_id', '=', owner).where('id', '=', canvasId).executeTakeFirstOrThrow()
  const knownKeys = new Map((await canvasKeys(tx, backend, owner, canvasId, schema)).map(row => [row.item_id, row.item_key]))
  const placements = await tx.selectFrom('mind_canvas_items').select(['id', 'node_id']).where('user_id', '=', owner).where('canvas_id', '=', canvasId).execute()
  const byKey = new Map(placements.map(row => [knownKeys.get(Number(row.id)) ?? digest([owner, canvasId, row.id].join(':')).slice(0, 32), row]))
  const nodes = new Map<string, number>()
  const keepItems = new Set<number>()
  for (const card of data.cards) {
    const previous = byKey.get(card.key)
    const ref = card.reference
    const target = ref ? refs.decode(ref.kind, ref.id) : undefined
    let nodeId: number | undefined
    if (ref && target !== undefined) {
      if (ref.kind === 'note') {
        const note = await tx.selectFrom('mind_nodes').select('id').where('user_id', '=', owner).where('kind', '=', 'note')
          .where('id', '=', target).where('deleted_at', 'is', null).executeTakeFirst()
        nodeId = note ? Number(note.id) : undefined
      } else {
        let node = await tx.selectFrom('mind_nodes').select(['id', 'deleted_at']).where('user_id', '=', owner)
          .where('ref_type', '=', ref.kind).where('ref_id', '=', target).executeTakeFirst()
        if (!node) {
          node = await tx.insertInto('mind_nodes').values({
            user_id: owner, kind: 'ref', title: card.title, content_md: '', content_plain: '', color: null,
            ref_type: ref.kind, ref_id: target, ref_snapshot: null, origin: 'user',
            indexed_at: null, indexed_hash: null, captured_at: now, created_at: now, updated_at: now, deleted_at: null, version: 1,
          }).returning(['id', 'deleted_at']).executeTakeFirstOrThrow()
        }
        nodeId = Number(node.id)
        if (node.deleted_at) await tx.updateTable('mind_nodes').set({ deleted_at: null, updated_at: now })
          .where('user_id', '=', owner).where('id', '=', nodeId).execute()
      }
    }
    if (nodeId === undefined && previous) {
      const local = await tx.selectFrom('mind_nodes').select(['id', 'kind']).where('user_id', '=', owner)
        .where('id', '=', Number(previous.node_id)).where('deleted_at', 'is', null).executeTakeFirst()
      // 保留这一端仍可使用的引用。另一端的文字卡片只提供可移植的显示内容。
      if (local && (local.kind === 'ref' || local.kind === 'note')) nodeId = Number(local.id)
    }
    if (nodeId === undefined) {
      const text = portableNote(card.content)
      const plain = mindNotePlainText(text)
      const fields = { title: card.title, content_md: text, content_plain: plain, color: card.color,
        indexed_at: null, indexed_hash: digest(plain), updated_at: now, deleted_at: null }
      const updated = previous ? await tx.updateTable('mind_nodes').set({ ...fields, version: sql<number>`version+1` })
        .where('user_id', '=', owner).where('id', '=', Number(previous.node_id)).where('kind', '=', 'canvas_note')
        .returning('id').executeTakeFirst() : undefined
      const node = updated ?? await tx.insertInto('mind_nodes').values({
        ...fields, user_id: owner, kind: 'canvas_note', origin: 'user', ref_type: null, ref_id: null, ref_snapshot: null,
        captured_at: now, created_at: now, version: 1,
      }).returning('id').executeTakeFirstOrThrow()
      nodeId = Number(node.id)
    }
    if ([...nodes.values()].includes(nodeId)) throw new Error('画布包含重复的引用卡片')
    const matching = placements.find(row => Number(row.node_id) === nodeId) ?? previous
    const geometry = { node_id: nodeId, x: card.x, y: card.y, w: card.w, h: card.h, z: card.z,
      collapsed: backend === 'sqlite' ? Number(card.collapsed) : card.collapsed, updated_at: now, deleted_at: null }
    const item = matching ? await tx.updateTable('mind_canvas_items').set(geometry)
      .where('user_id', '=', owner).where('canvas_id', '=', canvasId).where('id', '=', Number(matching.id)).returning('id').executeTakeFirstOrThrow() :
      await tx.insertInto('mind_canvas_items').values({ ...geometry, user_id: owner, canvas_id: canvasId, created_at: now, data_json: '{}' })
        .returning('id').executeTakeFirstOrThrow()
    const itemId = Number(item.id)
    await sql`DELETE FROM ${keysTable(backend, schema)} WHERE owner_id=${owner} AND canvas_id=${canvasId}
      AND item_key=${card.key} AND item_id<>${itemId}`.execute(tx)
    await sql`INSERT INTO ${keysTable(backend, schema)}(owner_id,canvas_id,item_id,item_key) VALUES(${owner},${canvasId},${itemId},${card.key})
      ON CONFLICT(owner_id,canvas_id,item_id) DO UPDATE SET item_key=excluded.item_key`.execute(tx)
    nodes.set(card.key, nodeId)
    keepItems.add(itemId)
  }
  const removeItems = placements.map(row => Number(row.id)).filter(item => !keepItems.has(item))
  if (removeItems.length) await tx.updateTable('mind_canvas_items').set({ deleted_at: now, updated_at: now })
    .where('user_id', '=', owner).where('canvas_id', '=', canvasId).where('id', 'in', removeItems).where('deleted_at', 'is', null).execute()

  const existingEdges = await tx.selectFrom('mind_relations').selectAll().where('user_id', '=', owner).where('canvas_id', '=', canvasId).execute()
  const keepEdges = new Set<number>()
  const anchors: Record<number, Edge['anchors']> = {}
  for (const edge of data.edges) {
    const from = nodes.get(edge.from)!, to = nodes.get(edge.to)!
    const source = Math.min(from, to), target = Math.max(from, to)
    const previous = existingEdges.find(row => Number(row.src_node_id) === source && Number(row.dst_node_id) === target &&
      row.rel_type === edge.type && row.edge_key === edge.key)
    const fields = { note: edge.note, updated_at: now, deleted_at: null }
    const result = previous ? await tx.updateTable('mind_relations').set(fields).where('user_id', '=', owner)
      .where('canvas_id', '=', canvasId).where('id', '=', Number(previous.id)).returning('id').executeTakeFirstOrThrow() :
      await tx.insertInto('mind_relations').values({
        ...fields, user_id: owner, canvas_id: canvasId, src_node_id: source, dst_node_id: target, rel_type: edge.type,
        edge_key: edge.key, origin: 'user', status: 'confirmed', created_at: now,
      }).returning('id').executeTakeFirstOrThrow()
    const edgeId = Number(result.id)
    keepEdges.add(edgeId)
    if (edge.anchors) anchors[edgeId] = from === source ? edge.anchors : { srcSide: edge.anchors.dstSide, dstSide: edge.anchors.srcSide }
  }
  const removeEdges = existingEdges.map(row => Number(row.id)).filter(edgeId => !keepEdges.has(edgeId))
  if (removeEdges.length) await tx.updateTable('mind_relations').set({ deleted_at: now, updated_at: now })
    .where('user_id', '=', owner).where('canvas_id', '=', canvasId).where('id', 'in', removeEdges).where('deleted_at', 'is', null).execute()
  const settings = { ...parseCanvasData(canvas.data_json), ...(data.view ?? {}), relationAnchors: anchors, detachedRelationIds: [] }
  await tx.updateTable('mind_maps').set({ title: data.title, ...(project !== undefined ? { project_id: project } : {}),
    data_json: JSON.stringify(settings), deleted_at: null, updated_at: now }).where('user_id', '=', owner).where('id', '=', canvasId).execute()
  await enqueueMindRagIndex(tx, backend, owner, 'canvas', String(canvasId), now, 'update')
  return canvasId
}
