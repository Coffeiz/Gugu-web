import type { ScheduledTaskLease } from '@gugu/scheduler'
import type { Pool } from 'pg'

/** 所有执行者使用数据库时钟。过期后只能重新领取，旧令牌不能复活或释放新租约。 */
export function createPostgresScheduledTaskLease(pool: Pool): ScheduledTaskLease {
  const deadline = "clock_timestamp() + $3::double precision * interval '1 millisecond'"
  return {
    async acquire(id, owner, ms) {
      const result = await pool.query(`INSERT INTO scheduled_task_leases (task_id, owner_token, expires_at)
        VALUES ($1, $2, ${deadline})
        ON CONFLICT (task_id) DO UPDATE SET owner_token = EXCLUDED.owner_token, expires_at = ${deadline}
        WHERE scheduled_task_leases.expires_at <= clock_timestamp()`, [id, owner, ms])
      return result.rowCount === 1
    },
    async renew(id, owner, ms) {
      const result = await pool.query(`UPDATE scheduled_task_leases SET expires_at = ${deadline}
        WHERE task_id = $1 AND owner_token = $2 AND expires_at > clock_timestamp()`, [id, owner, ms])
      return result.rowCount === 1
    },
    async release(id, owner) {
      await pool.query('DELETE FROM scheduled_task_leases WHERE task_id = $1 AND owner_token = $2', [id, owner])
    },
    async isHeld(id) {
      const result = await pool.query('SELECT 1 FROM scheduled_task_leases WHERE task_id = $1 AND expires_at > clock_timestamp()', [id])
      return result.rowCount === 1
    },
  }
}
