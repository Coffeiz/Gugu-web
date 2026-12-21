import type { FileHandle } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { openLocalFile } from '@gugu/fs/node'
import { sql, type Transaction } from 'kysely'
import type { Database } from '../data/schema.js'
import { CoreError } from '../contracts/index.js'
import { sqliteUserSessionFilter } from '../agent/sessions/sqlite-user-sessions.js'
import type { DesktopMemoryFiles } from '../agent/memory/desktop-files.js'

async function* scanAttachment(handle: FileHandle, size: number, emit: boolean) {
  const digest = createHash('sha256')
  let count = 0
  for await (const chunk of handle.createReadStream({ start: 0, autoClose: false })) {
    count += chunk.length
    if (count > size) throw new CoreError('storage_error', '对话附件在导出时发生变化')
    digest.update(chunk)
    if (emit) yield chunk
  }
  if (count !== size) throw new CoreError('storage_error', '对话附件在导出时发生变化')
  return digest.digest('hex')
}

export const portablePreferenceKeys = [
  'locale', 'theme', 'theme_family', 'palette', 'last_stages', 'stage_templates',
  'custom_reply_style_enabled', 'custom_reply_style', 'pm_stages_expanded', 'calendar_week_start',
  'default_view', 'im_tool_display_mode', 'show_intermediate_replies', 'tool_injection_mode',
] as const

type Relation = { relation_type: string; target_type: string; target_portable_id: string }
type RecordWriter = (type: string, id: number | string, created: string, updated: string | null,
  deleted: string | null, fields: object, relations?: Relation[]) => string
type Add = (path: string, rows: Iterable<string | Uint8Array> | AsyncIterable<string | Uint8Array>, category: string) => Promise<void>
type Row = { id: number; created_at: string; updated_at?: string | null; deleted_at?: string | null }
type Projection = { fields: object; relations?: Relation[] }

const draftItems = z.array(z.object({
  key: z.number().int().positive(), text: z.string().max(200_000),
  attachments: z.array(z.object({ attach_id: z.string() })).optional(),
})).max(200)

function parseObject(value: string): Record<string, unknown> {
  const data: unknown = JSON.parse(value)
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw new CoreError('storage_error', '归档源数据格式无效')
  return Object.fromEntries(Object.entries(data))
}

export async function exportDesktopRelatedRecords(
  tx: Transaction<Database>, owner: string, add: Add, write: RecordWriter,
  portableId: (type: string, key: number | string, created: string) => string,
  projects: ReadonlyMap<number, string>, memory: Pick<DesktopMemoryFiles, 'readAll' | 'listImMemoryFiles'> | undefined,
  options: { includeDrafts?: boolean; includeImMemory?: boolean; attachmentRoot?: string },
) {
  const ids = new Map<string, ReadonlyMap<number, string>>([['project', projects]])
  const ref = (name: string, type: string, id: number | null): Relation[] => {
    const target = id === null ? undefined : ids.get(type)?.get(id)
    return target ? [{ relation_type: name, target_type: type, target_portable_id: target }] : []
  }

  async function records<T extends Row>(
    path: string, category: string, type: string, rows: AsyncIterable<T>,
    project: (row: T) => Projection | undefined, remember = false,
  ) {
    const map = new Map<number, string>()
    if (remember) ids.set(type, map)
    async function* serialize() {
      for await (const row of rows) {
        const value = project(row)
        if (!value) continue
        if (remember) map.set(row.id, portableId(type, row.id, row.created_at))
        yield write(type, row.id, row.created_at, row.updated_at ?? null, row.deleted_at ?? null, value.fields, value.relations)
      }
    }
    await add('records/' + path, serialize(), category)
  }

  const preferences = (await sql<{ id: number; updated_at: string; data_json: string }>`
    SELECT id,updated_at,data_json FROM user_preferences WHERE user_id=${owner}`.execute(tx)).rows[0]
  if (preferences) {
    const data = parseObject(preferences.data_json)
    await add('records/preferences.json', [write('preferences', preferences.id, preferences.updated_at, null, null, {
      data: Object.fromEntries(portablePreferenceKeys.filter(key => Object.hasOwn(data, key)).map(key => [key, data[key]])),
    })], 'preferences')
  }

  await records('calendar/events.jsonl', 'calendar', 'calendar_event',
    tx.selectFrom('calendar_events').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ title, date, time, end_time, type, contact_name, description, project_id }) => ({
      fields: { title, date, time, end_time, type, client: contact_name, description },
      relations: ref('project', 'project', project_id),
    }), true)
  await records('mind/canvases.jsonl', 'mind', 'mind_map',
    tx.selectFrom('mind_maps').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ title, data_json, project_id }) => ({
      fields: { title, data: parseObject(data_json) }, relations: ref('project', 'project', project_id),
    }), true)
  await records('mind/nodes.jsonl', 'mind', 'mind_node',
    tx.selectFrom('mind_nodes').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ kind, title, content_md, content_plain, color, origin, captured_at, ref_type, ref_id }) => {
      const types: Record<string, string> = { project: 'project', event: 'calendar_event', canvas: 'mind_map' }
      const target = ref_type && types[ref_type]
      const relations = kind === 'ref' && target ? ref('referenced_object', target, ref_id) : []
      return { fields: { kind, title, content_md, content_plain, color, origin, captured_at }, relations }
    }, true)
  await records('mind/canvas_items.jsonl', 'mind', 'mind_canvas_item',
    tx.selectFrom('mind_canvas_items').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ canvas_id, node_id, x, y, w, h, z, collapsed, data_json }) => {
      const relations = [...ref('canvas', 'mind_map', canvas_id), ...ref('node', 'mind_node', node_id)]
      if (relations.length === 2) return { fields: { x, y, w, h, z, collapsed: !!collapsed, data: parseObject(data_json) }, relations }
    })
  await records('mind/relations.jsonl', 'mind', 'mind_relation',
    tx.selectFrom('mind_relations').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ canvas_id, src_node_id, dst_node_id, rel_type, edge_key, origin, status, note }) => {
      const ends = [...ref('source', 'mind_node', src_node_id), ...ref('target', 'mind_node', dst_node_id)]
      if (ends.length === 2) return { fields: { rel_type, edge_key, origin, status, note }, relations: [...ends, ...ref('canvas', 'mind_map', canvas_id)] }
    })
  await records('scheduled_tasks.jsonl', 'scheduled_tasks', 'scheduled_task',
    tx.selectFrom('scheduled_tasks').selectAll().where('user_id', '=', owner).orderBy('id').stream(),
    ({ name, payload, cron, schedule_kind, interval_minutes, start_at, end_at, event_id }) => ({
      fields: { name, payload, cron, schedule_kind, interval_minutes, start_at, end_at },
      relations: ref('event', 'calendar_event', event_id),
    }))

  // 对话和草稿仍由桌面 SQLite 的专用存储管理。
  const chats = tx.withTables<{
    conversation_sessions: Row & { user_id: string; title: string; title_locked: number; summary: string }
    conversation_batches: Row & { session_id: number; version: string; round_id: string | null }
    conversation_messages: Row & { session_id: number; conversation_seq: number; canonical_batch_id: number | null;
      role: string; content: string; quoted_text: string | null; sent_at: string | null }
    conversation_pending_queues: { id: number; user_id: string; session_id: number | null; items: string; updated_at: string }
  }>()
  await records('conversations/sessions.jsonl', 'conversations', 'conversation',
    chats.selectFrom('conversation_sessions as s').selectAll('s').where('s.user_id', '=', owner)
      .where(sqliteUserSessionFilter(owner)).orderBy('s.id').stream(),
    ({ title, title_locked, summary }) => ({ fields: { title, title_locked: !!title_locked, summary } }), true)
  await records('conversations/batches.jsonl', 'conversations', 'conversation_batch',
    chats.selectFrom('conversation_batches as b').innerJoin('conversation_sessions as s', 's.id', 'b.session_id')
      .selectAll('b').where('s.user_id', '=', owner).where(sqliteUserSessionFilter(owner)).orderBy('b.id').stream(),
    ({ version, round_id, session_id }) => ({
      fields: { version, round_id }, relations: ref('session', 'conversation', session_id),
    }), true)
  await records('conversations/messages.jsonl', 'conversations', 'message',
    chats.selectFrom('conversation_messages as m').innerJoin('conversation_sessions as s', 's.id', 'm.session_id')
      .selectAll('m').where('s.user_id', '=', owner).where(sqliteUserSessionFilter(owner)).orderBy('m.session_id').orderBy('m.conversation_seq').stream(),
    ({ role, content, quoted_text, sent_at, session_id, canonical_batch_id }) => ({
      fields: { role, content, quoted_text, sent_at },
      relations: [...ref('session', 'conversation', session_id), ...ref('batch', 'conversation_batch', canonical_batch_id)],
    }), !!options.attachmentRoot)

  const draftAttachments = new Set<string>()
  const exportedAttachments = new Map<string, string>()
  const draftRows = () => chats.selectFrom('conversation_pending_queues')
    .selectAll().where('user_id', '=', owner).orderBy('id').stream()
  const portableDraft = (sessionId: number | null) => sessionId === null || ids.get('conversation')?.has(sessionId)
  function parseDraftItems(raw: string) {
    const parsed = draftItems.safeParse(JSON.parse(raw))
    if (!parsed.success) throw new CoreError('storage_error', '草稿数据格式无效')
    return parsed.data
  }
  if (options.includeDrafts !== false && options.attachmentRoot) {
    for await (const row of draftRows()) {
      if (!portableDraft(row.session_id)) continue
      for (const { attachments } of parseDraftItems(row.items))
        for (const { attach_id } of attachments ?? []) draftAttachments.add(attach_id)
    }
  }

  if (options.attachmentRoot) {
    const attachmentRoot = options.attachmentRoot
    type Attachment = { created_at: string; attach_id: string; message_id: number | null; storage_key: string; state: string
      name: string; ext: string; mime: string | null; kind: string; size: number; duration: number | null;
      img_width: number | null; img_height: number | null; attached_at: string | null; transcript: string | null; quoted: number | null }
    const assetPath = 'assets/chat/chat_attachment.bin'
    const records: string[] = []
    async function* assets() {
      let end = 0
      const offsets = new Map<number, Map<string, number>>()
      let after = ''
      for (;;) {
        const { rows } = await sql<Attachment>`
          SELECT a.attach_id,a.message_id,a.storage_key,a.state,a.name,a.ext,a.mime,a.kind,a.size,
                 a.duration,a.img_width,a.img_height,a.created_at,a.attached_at,
                 CASE WHEN a.kind='voice' THEN json_extract(a.extra,'$.transcript') END AS transcript,
                 json_extract(a.extra,'$.quoted') AS quoted
          FROM chat_attachments a LEFT JOIN conversation_messages m ON m.id=a.message_id
          LEFT JOIN conversation_sessions s ON s.id=m.session_id
          WHERE a.user_id=${owner} AND a.attach_id>${after}
            AND (a.state='draft' OR (a.state='attached' AND s.user_id=${owner} AND ${sqliteUserSessionFilter(owner)}))
          ORDER BY a.attach_id LIMIT 256`.execute(tx)
        if (!rows.length) break
        for (const row of rows) {
          after = row.attach_id
          if (row.state === 'draft' && !draftAttachments.has(row.attach_id)) continue
          if (!/^[a-f0-9]{32}$/u.test(row.attach_id) || row.storage_key !== '.chat_attachments/' + row.attach_id)
            throw new CoreError('storage_error', '对话附件路径无效')
          const file = await openLocalFile(attachmentRoot, row.storage_key)
          if (!file) throw new CoreError('storage_error', '部分对话附件已丢失，无法生成完整归档')
          const size = row.size
          const known = offsets.get(size)
          let sha256: string
          let offset: number
          try {
            if (file.size !== size) throw new CoreError('storage_error', '对话附件大小与记录不符')
            // 首次遇到该大小时直接串流。仅同大小候选需要先校验内容再决定是否写入。
            const candidate = known ? yield* scanAttachment(file.handle, size, false) : undefined
            const previous = candidate === undefined ? undefined : known?.get(candidate)
            if (candidate !== undefined && previous !== undefined) {
              offset = previous
              sha256 = candidate
            } else {
              sha256 = yield* scanAttachment(file.handle, size, true)
              if (candidate !== undefined && sha256 !== candidate)
                throw new CoreError('storage_error', '对话附件在导出时发生变化')
              offset = end
              end += size
              offsets.set(size, (known ?? new Map<string, number>()).set(sha256, offset))
            }
          } finally { await file.handle.close() }
          const { name, ext, mime, kind, duration, img_width, img_height, state, attached_at } = row
          if (state === 'draft')
            exportedAttachments.set(row.attach_id, portableId('chat_attachment', row.attach_id, row.created_at))
          const extra = { ...(row.transcript ? { transcript: row.transcript } : {}), ...(row.quoted ? { quoted: true } : {}) }
          records.push(write('chat_attachment', row.attach_id, row.created_at, null, null, {
            name, ext, mime, kind, size, duration, img_width, img_height, state, attached_at, extra,
            asset: { path: assetPath, offset, size, sha256, mime_type: mime },
          }, ref('message', 'message', row.message_id)))
        }
      }
    }
    await add(assetPath, assets(), 'conversations')
    await add('records/conversations/attachments.jsonl', records, 'conversations')
  }

  async function* drafts() {
    for await (const row of draftRows()) {
      if (!portableDraft(row.session_id)) continue
      yield write('pending_queue', row.id, row.updated_at, row.updated_at, null, {
        items: parseDraftItems(row.items).map(({ key, text, attachments }) => ({
          key, text, attachments: (attachments ?? []).flatMap(({ attach_id }) => {
            const id = exportedAttachments.get(attach_id)
            return id ? [{ attachment_portable_id: id }] : []
          }),
        })),
      }, ref('session', 'conversation', row.session_id))
    }
  }
  if (options.includeDrafts !== false) await add('records/conversations/drafts.jsonl', drafts(), 'drafts')

  const docs = await memory?.readAll() ?? {}
  const pending = (await sql<{target: string; body: string}>`
    SELECT target,body FROM desktop_agent_memory WHERE user_id=${owner}
    UNION ALL SELECT target,body FROM desktop_agent_memory_documents WHERE user_id=${owner}`.execute(tx)).rows
  for (const { target, body } of pending) docs[target] = body
  for (const target of ['profile', 'pattern', 'daily', 'memory', 'summary', 'stance', 'lens']) {
    const body = docs[target] ?? (target === 'pattern' ? docs.facts : undefined)
    if (body !== undefined && !['', '[]', '{}'].includes(body.trim())) {
      const ext = target === 'daily' || target === 'memory' ? 'md' : 'json'
      await add(`memory/owner/${target}.${ext}`, [body], 'owner_memory')
    }
  }

  if (options.includeImMemory && memory) {
    const scopes = new Map<string, string>()
    for await (const { platform, bot_id, scope_type, scope_id, filename, body } of memory.listImMemoryFiles(tx)) {
      const hash = createHash('sha256').update([platform, bot_id, scope_type, scope_id].join('\0')).digest('hex').slice(0, 32)
      scopes.set(hash, JSON.stringify({ platform, bot_id, scope_type, scope_id, deleted: false }) + '\n')
      await add(`memory/im/scopes/${hash}/${filename}`, [body], 'im_memory')
    }
    if (scopes.size) await add('memory/im/scopes.jsonl', scopes.values(), 'im_memory')
  }
}
