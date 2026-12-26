import { sql, type Kysely } from 'kysely'
import { CoreError } from '../../contracts/index.js'
import type { Database } from '../../data/schema.js'

/** 会话删除和任务结果回收必须同事务执行，活跃任务需要先由用户停止。 */
export async function clearSessionTasks(tx: Kysely<Database>, owner: string, id: number) {
  const scope = sql`user_id=${owner} AND session_id=${String(id)}`
  const { rows } = await sql`SELECT 1 FROM agent_background_tasks WHERE ${scope}
    AND status IN ('queued','running') LIMIT 1`.execute(tx)
  if (rows.length) throw new CoreError('conflict', '请先停止会话中正在运行的任务')
  await sql`DELETE FROM agent_background_tasks WHERE ${scope}`.execute(tx)
}
