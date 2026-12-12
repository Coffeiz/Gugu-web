import { sqliteUserConversation } from '../agent/sessions/sqlite-user-conversations.js'
import { discoverSkillBundles } from '../agent/skills/bundle-store.js'
import { sql, type Kysely } from 'kysely'
import { dataContext } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import type { DesktopMemoryFiles } from '../agent/memory/desktop-files.js'

const sources = [
  ['preferences', 'user_preferences'],
  ['projects', 'projects'],
  ['clients', 'clients'],
  ['calendar', 'calendar_events'],
  ['mind', 'mind_nodes'],
  ['mind', 'mind_maps'],
  ['mind', 'mind_canvas_items'],
  ['mind', 'mind_relations'],
  ['scheduled_tasks', 'scheduled_tasks'],
] as const

// 此处统计本地 SQLite 记录。归档范围由后续的可移植投影定义。
export async function readDesktopDataInventory(db: Kysely<Database>, ownerId: string, memoryFiles?: Pick<DesktopMemoryFiles, 'readAll'>, skillDataRoot?: string) {
  const owner = dataContext(ownerId).ownerId.replaceAll('-', '')
  return db.transaction().execute(async trx => {
    const bundles = skillDataRoot ? await Promise.all([
      discoverSkillBundles(skillDataRoot, ownerId, 'user'),
      discoverSkillBundles(skillDataRoot, ownerId, 'clawhub'),
    ]) : []
    const counts: Record<string, number> = { skills: bundles.reduce((sum, result) => sum + result.skills.length, 0) }
    for (const [category, table] of sources) {
      const { rows } = await sql<{ count: number }>`
        SELECT COUNT(*) AS count FROM ${sql.table(table)} WHERE user_id = ${owner}
      `.execute(trx)
      counts[category] = (counts[category] ?? 0) + Number(rows[0]!.count)
    }
    const { rows: [conversation] } = await sql<{ sessions: number; messages: number; batches: number; attachments: number }>`
      WITH sessions AS (SELECT s.id FROM conversation_sessions s WHERE s.user_id = ${owner} AND ${sqliteUserConversation(owner)})
      SELECT (SELECT COUNT(*) FROM sessions) AS sessions,
             (SELECT COUNT(*) FROM conversation_messages m JOIN sessions s ON s.id = m.session_id) AS messages,
             (SELECT COUNT(*) FROM conversation_batches b JOIN sessions s ON s.id = b.session_id) AS batches,
             (SELECT COUNT(*) FROM chat_attachments a JOIN conversation_messages m ON m.id = a.message_id
              JOIN sessions s ON s.id = m.session_id WHERE a.user_id = ${owner}
              AND a.state = 'attached') AS attachments
    `.execute(trx)
    counts.desktop_sessions = Number(conversation!.sessions)
    counts.desktop_messages = Number(conversation!.messages)
    counts.desktop_batches = Number(conversation!.batches)
    counts.desktop_attachments = Number(conversation!.attachments)
    const queued = await sql<{ target: string; body: string }>`
      SELECT target, body FROM desktop_agent_memory WHERE user_id = ${owner}
      UNION ALL SELECT target, body FROM desktop_agent_memory_documents WHERE user_id = ${owner}
    `.execute(trx)
    const memory = new Map(Object.entries(await memoryFiles?.readAll() ?? {}))
    for (const row of queued.rows) memory.set(row.target, row.body)
    counts.owner_memory = [...memory.values()].filter(body => !['', '[]', '{}'].includes(body.trim())).length
    return counts
  })
}
