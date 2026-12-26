import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { createMindReferenceSuggester, MindReferenceMessage, MindReferenceSuggestionItem } from '@gugu/core/mind'
import { parseRequestInteger } from '../../http/request.js'
import type { Pool } from 'pg'
import { listUserSkillBundles } from '@gugu/core/skills'

export type MindReferenceSuggestOperations = ReturnType<typeof createMindReferenceSuggester> & {
  suggestBusiness?: ReturnType<typeof createMindReferenceSuggester>['suggest']
  suggestWithDiskFiles?: ReturnType<typeof createMindReferenceSuggester>['suggest'] }

export function registerMindReferenceSuggestRoute(app: FastifyInstance, options: {
  ownerId(request: FastifyRequest): string
  operations: MindReferenceSuggestOperations
}): void {
  app.get('/api/v1/mind/ref-suggest', async (request, reply) => {
    const raw = request.query && typeof request.query === 'object' && !Array.isArray(request.query)
      ? request.query as Record<string, unknown>
      : {}
    if (raw.q !== undefined && typeof raw.q !== 'string')
      return reply.code(422).send({ detail: 'q 必须是字符串' })
    const rawLimit = raw.limit === undefined ? '6' : raw.limit
    const limit = parseRequestInteger(rawLimit)
    if (typeof limit !== 'number' || limit < 1 || limit > 20)
      return reply.code(422).send({ detail: 'limit 必须是 1 到 20 之间的整数' })
    const suggest = raw.disk === 'business' && options.operations.suggestBusiness
      ? options.operations.suggestBusiness : raw.disk === '1' ? options.operations.suggestWithDiskFiles ?? options.operations.suggest : options.operations.suggest
    return suggest(options.ownerId(request), typeof raw.q === 'string' ? raw.q : '', limit)
  })
}

type Row = Record<string, unknown>

function rowItem(type: string, row: Row, label: unknown, subtitle?: unknown, id: unknown = row.id): MindReferenceSuggestionItem {
  const normalizedId = typeof id === 'string' && type !== 'mcp' && /^\d+$/.test(id) ? Number(id) : id
  return {
    type,
    id: typeof normalizedId === 'number' || typeof normalizedId === 'string' ? normalizedId : Number(normalizedId),
    label: String(label ?? ''),
    subtitle: subtitle === undefined || subtitle === null ? null : String(subtitle),
  }
}

async function recent(pool: Pool, ownerId: string, limit: number, dataRoot?: string): Promise<MindReferenceSuggestionItem[]> {
  const [projects, events, notes, canvasNotes, mcpServers, tasks, fileSkills, contacts] = await Promise.all([
    pool.query<Row>('SELECT id, name, contact_name AS client FROM projects WHERE user_id=$1 AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT $2', [ownerId, limit]),
    pool.query<Row>('SELECT id, title, date FROM calendar_events WHERE user_id=$1 AND deleted_at IS NULL ORDER BY date DESC LIMIT $2', [ownerId, limit]),
    pool.query<Row>(
      "SELECT id, title, left(content_plain, 60) AS excerpt FROM mind_nodes WHERE user_id=$1 AND kind='note' AND deleted_at IS NULL ORDER BY updated_at DESC, id DESC LIMIT $2",
      [ownerId, limit],
    ),
    pool.query<Row>(
      `SELECT n.id, n.title, ci.canvas_id FROM mind_nodes n
       JOIN mind_canvas_items ci ON ci.node_id=n.id
       JOIN mind_maps mm ON mm.id=ci.canvas_id
       WHERE n.user_id=$1 AND n.kind='canvas_note' AND n.deleted_at IS NULL
         AND ci.user_id=$1 AND ci.deleted_at IS NULL AND mm.user_id=$1
       ORDER BY n.updated_at DESC, n.id DESC LIMIT $2`,
      [ownerId, limit],
    ),
    pool.query<Row>(
      `SELECT id, name, transport FROM user_mcp_servers
       WHERE user_id=$1 OR scope='platform' ORDER BY name LIMIT $2`, [ownerId, limit],
    ),
    pool.query<Row>(
      `SELECT id, name, cron FROM scheduled_tasks
       WHERE user_id=$1 AND enabled IS TRUE AND (end_at IS NULL OR end_at > now())
       ORDER BY updated_at DESC LIMIT $2`, [ownerId, limit],
    ),
    dataRoot ? listUserSkillBundles(dataRoot, ownerId) : Promise.resolve({ skills: [] }),
    pool.query<Row>('SELECT id, name FROM clients WHERE user_id=$1 ORDER BY id DESC LIMIT $2', [ownerId, limit]),
  ])
  return [
    ...projects.rows.map(row => rowItem('project', row, row.name, row.client)),
    ...contacts.rows.map(row => rowItem('client', row, row.name)),
    ...events.rows.map(row => rowItem('event', row, row.title, row.date)),
    ...notes.rows.map(row => ({ ...rowItem('canvas_note', row, row.title || row.excerpt || '笔记', '笔记'), sourceKind: 'note' as const })),
    ...canvasNotes.rows.map(row => ({ ...rowItem('canvas_note', row, row.title || '无标题画布便签', `画布 ${row.canvas_id}`), sourceKind: 'canvas_note' as const })),
    ...fileSkills.skills.slice(0, limit).map(skill => rowItem('skill', {}, skill.name, skill.description_short, skill.id)),
    ...mcpServers.rows.map(row => rowItem('mcp', row, row.name, row.transport, String(row.id))),
    ...tasks.rows.map(row => rowItem('scheduled_task', row, row.name, row.cron)),
  ]
}

export function createPostgresMindReferenceSuggestionPorts(pool: Pool, dataRoot?: string) {
  return {
    recent: (ownerId: string, limit: number) => recent(pool, ownerId, limit, dataRoot),
    async matchingMessages(ownerId: string, query: string, limit: number) {
      const result = await pool.query<Row>(
        `SELECT m.id, m.content, s.title AS session_title FROM agent_messages m
         JOIN agent_sessions s ON s.id=m.session_id
         WHERE s.user_id=$1 AND m.content_json IS NULL AND m.role <> 'summary' AND m.content ILIKE $2
         ORDER BY m.created_at DESC LIMIT $3`,
        [ownerId, `%${query}%`, limit],
      )
      return result.rows.map((row): MindReferenceMessage => ({
        id: typeof row.id === 'string' && /^\d+$/.test(row.id) ? Number(row.id) : row.id as number | string,
        content: String(row.content ?? ''),
        sessionTitle: row.session_title === null || row.session_title === undefined ? null : String(row.session_title),
      }))
    },
  }
}
