import { sql, type Kysely } from 'kysely'
import { CoreError, dataContext, type Fields } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import { utc } from '../data/codec.js'

type QueuedNotice = { mutation_id: string; title: string; content: string; created_at: string }

export async function desktopTaskNoticeSync(db: Kysely<Database>, ownerId: string, input: Fields) {
  const owner = dataContext(ownerId).ownerId
  const { action, account, mutationId } = input
  if (typeof account !== 'string' || account.length > 4096 || typeof action !== 'string' ||
      !['status', 'enable', 'disable', 'rebind', 'next', 'ack'].includes(action) ||
      (action === 'ack' && (typeof mutationId !== 'string' || !/^[a-f0-9]{32}$/.test(mutationId))))
    throw new CoreError('invalid_request', '定时任务通知同步请求无效')

  return db.transaction().execute(async tx => {
    const { rows: [consent] } = await sql<{ account: string }>`SELECT account FROM desktop_task_notice_consent
      WHERE owner=${owner}`.execute(tx)
    const enabled = consent?.account === account && Boolean(account)
    if (action === 'status') return { enabled }
    if ((action === 'disable' && enabled) || ((action === 'enable' || action === 'rebind') && consent && !enabled)) {
      await sql`DELETE FROM desktop_task_notice_consent WHERE owner=${owner}`.execute(tx)
      await sql`DELETE FROM desktop_task_notice_outbox WHERE owner=${owner}`.execute(tx)
    }
    if (action === 'enable' && account && !enabled) {
      await sql`INSERT INTO desktop_task_notice_consent(owner,account) VALUES (${owner},${account})`.execute(tx)
      return { enabled: true }
    }
    if (action === 'disable' || action === 'rebind' || action === 'enable') return { enabled: action === 'rebind' && enabled }
    if (!enabled) return null
    if (action === 'ack') {
      await sql`DELETE FROM desktop_task_notice_outbox WHERE owner=${owner} AND mutation_id=${mutationId}`.execute(tx)
      return null
    }
    const { rows: [next] } = await sql<QueuedNotice>`SELECT mutation_id,title,content,created_at
      FROM desktop_task_notice_outbox WHERE owner=${owner} ORDER BY sequence LIMIT 1`.execute(tx)
    return next ? { ...next, created_at: utc(next.created_at).replace(' ', 'T') } : null
  })
}
