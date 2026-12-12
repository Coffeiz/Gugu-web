import type { Pool } from 'pg'
import { withPostgresTransaction } from '@gugu/database/postgres/transaction'
import { withNotificationRetention } from '@gugu/core/notifications'

export const taskNoticeBodyLimit = 4 * 1024 * 1024
export function parseTaskNotice(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const { mutation_id, title, content, created_at } = value as Record<string, unknown>
  if (typeof mutation_id !== 'string' || !/^[a-f0-9]{32}$/.test(mutation_id) ||
      typeof title !== 'string' || [...title].length > 200 || typeof content !== 'string' ||
      typeof created_at !== 'string' || !Number.isFinite(Date.parse(created_at))) return null
  return { mutation_id, title, content, createdAt: new Date(created_at).toISOString() }
}

export async function importTaskNotice(pool: Pool, owner: string, device: string, registered: Date | string,
  notice: NonNullable<ReturnType<typeof parseTaskNotice>>, enterprise = false) {
  const table = enterprise ? 'gugu_sync.task_notification_receipts' : 'gugu_saas.task_notification_receipts'
  return withPostgresTransaction(pool, async client => {
    const receipt = await client.query(`INSERT INTO ${table}(owner_id,device_id,mutation_id)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING mutation_id`, [owner, device, notice.mutation_id])
    if (!receipt.rowCount) return null
    const result = await withNotificationRetention(client, owner, 'scheduled_task', connection => connection.query(
      `INSERT INTO public.site_notifications(title,content,color,target,bubble,persist,created_by,created_at)
       VALUES ($1,$2,'#7b7fb2',$3,FALSE,TRUE,'scheduled_task',GREATEST($4::timestamptz,LEAST($5::timestamptz,clock_timestamp()))) RETURNING id`,
      [notice.title, notice.content, owner, registered, notice.createdAt],
    ))
    await client.query("SELECT pg_notify($1, $2)", [enterprise ? 'gugu_webhost_sync' : 'gugu_saas_sync', owner + ':notifications'])
    return Number(result.rows[0]?.id)
  })
}
