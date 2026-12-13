import { CoreError } from '@gugu/core'
import { serializeTerminalRow, type TerminalRecordRow } from '@gugu/core/terminals/list'
import { sql, type Kysely } from 'kysely'
import type { RedisEventPublisher } from '../../adapters/cache/redis-events.js'

/** 目录标识只定位当前用户的资源，不接受客户端路径。锁定项目以串行创建工作区声明。 */
async function resolveDirectory<DB>(tx: Kysely<DB>, owner: string, directory: string) {
  if (directory === 'personal') return null
  const id = Number(directory.split(':')[1])
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) throw new CoreError('invalid_request', '目录无效')
  if (directory === `workspace:${id}`) {
    const { rows } = await sql`SELECT w.id FROM workspaces w JOIN workspace_directories d
      ON d.user_id=w.user_id AND d.id=w.directory_id
      WHERE w.user_id=${owner} AND w.id=${id} AND w.enabled AND w.kind='directory' AND d.deleted_at IS NULL FOR SHARE`.execute(tx)
    if (!rows.length) throw new CoreError('not_found', '工作区不可用')
    return id
  }
  if (directory !== `project:${id}`) throw new CoreError('invalid_request', '目录无效')
  const [project] = (await sql<{ name: string }>`SELECT name FROM projects WHERE user_id=${owner} AND id=${id}
    AND status='active' AND NOT archived AND deleted_at IS NULL FOR UPDATE`.execute(tx)).rows
  if (!project) throw new CoreError('not_found', '项目不在进行中')
  const [existing] = (await sql<{ id: number; enabled: boolean }>`SELECT id,enabled FROM workspaces
    WHERE user_id=${owner} AND kind='project' AND project_id=${id} ORDER BY enabled DESC,id LIMIT 1 FOR SHARE`.execute(tx)).rows
  if (existing) {
    if (!existing.enabled) throw new CoreError('invalid_request', '项目工作区已停用')
    return existing.id
  }
  const result = await sql<{ id: number }>`INSERT INTO workspaces
    (user_id,name,kind,project_id,enabled,is_default,created_at,updated_at)
    VALUES (${owner},${project.name},'project',${id},TRUE,FALSE,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id`.execute(tx)
  return result.rows[0]!.id
}

export function terminalDirectories<DB>(db: Kysely<DB>, stop: (owner: string, id: string, tx: Kysely<DB>) => Promise<void>,
  publisher: Pick<RedisEventPublisher, 'publishResourceChanged'>) {
  const independent = sql`t.source='user' AND t.mode='interactive-pty' AND t.session_id IS NULL AND t.run_id IS NULL`
  return {
    async bindDirectory(owner: string, id: string, directory: string, origin: string | null) {
      const terminal = await db.transaction().execute(async tx => {
        const [current] = (await sql<{ status: string }>`SELECT status FROM terminal_sessions t
          WHERE t.owner_id=${owner} AND t.id=${id} AND ${independent} FOR UPDATE`.execute(tx)).rows
        if (!current) throw new CoreError('not_found', '终端不存在')
        const workspace = await resolveDirectory(tx, owner, directory)
        await stop(owner, id, tx)
        const paused = ['terminated','exited'].includes(current.status)
        const [row] = (await sql<TerminalRecordRow>`UPDATE terminal_sessions SET workspace_id=${workspace},
          status=${paused ? current.status : 'idle'},pty_pid=NULL,pty_sandbox_id=NULL,updated_at=CURRENT_TIMESTAMP
          WHERE id=${id} AND owner_id=${owner} RETURNING *`.execute(tx)).rows
        return serializeTerminalRow(row!, true)
      })
      await publisher.publishResourceChanged({ ownerId: owner, resource: 'terminals', operation: 'update', entityId: id,
        origin, payload: { terminal, reset: true } }).catch(() => {})
      return terminal
    },
    async reapProjects() {
      const expired = sql`SELECT t.id,t.owner_id FROM terminal_sessions t JOIN workspaces w
        ON w.id=t.workspace_id AND w.user_id=t.owner_id AND w.kind='project'
        LEFT JOIN projects p ON p.id=w.project_id AND p.user_id=t.owner_id
        WHERE ${independent} AND (p.id IS NULL OR p.status='done' OR p.archived OR p.deleted_at IS NOT NULL)`
      const { rows } = await sql<{ id: string; owner_id: string }>`${expired}`.execute(db)
      let failed = false
      for (const { id, owner_id: owner } of rows) {
        const removed = await db.transaction().execute(async tx => {
          const check = await sql`${expired} AND t.id=${id} AND t.owner_id=${owner} FOR UPDATE OF t SKIP LOCKED`.execute(tx)
          if (!check.rows.length) return false
          await stop(owner, id, tx)
          await sql`DELETE FROM terminal_events WHERE terminal_id=${id}`.execute(tx)
          await sql`DELETE FROM terminal_sessions WHERE owner_id=${owner} AND id=${id}`.execute(tx)
          return true
        }).catch(() => { failed = true; return false })
        if (removed) await publisher.publishResourceChanged({ ownerId: owner, resource: 'terminals', operation: 'delete',
          entityId: id, origin: null }).catch(() => {})
      }
      if (failed) throw new Error('部分项目终端未能清理')
    },
  }
}
