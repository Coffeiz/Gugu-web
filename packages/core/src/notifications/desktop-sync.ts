import { sql, type Kysely } from 'kysely'
import { CoreError, dataContext, type Fields } from '../contracts/index.js'
import type { Database } from '../data/schema.js'
import { createKyselyNotificationOperations, NOTIFICATION_HISTORY_LIMIT } from './notifications.js'
import { utc } from '../data/codec.js'

type QueuedNotice = { mutation_id: string; title: string; content: string; created_at: string }

export async function desktopTaskNoticeSync(db: Kysely<Database>, ownerId: string, input: Fields) {
  const owner = dataContext(ownerId).ownerId
  const { action, account, mutationId, states } = input
  if (typeof account !== 'string' || account.length > 4096 || typeof action !== 'string' ||
      !['status', 'enable', 'disable', 'rebind', 'next', 'ack', 'reconcile-reads'].includes(action) ||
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
    if (action === 'reconcile-reads') {
      if (!Array.isArray(states) || states.length > NOTIFICATION_HISTORY_LIMIT || !states.every(row =>
        row && Number.isSafeInteger(row.id) && row.id > 0 && row.id <= 2147483647 &&
        typeof row.key === 'string' && row.key.length === 154 && typeof row.unread === 'boolean'))
        throw new CoreError('invalid_request', '通知已读状态无效')
      const operations = createKyselyNotificationOperations<Database>(tx, 'sqlite')
      const registered = '1970-01-01T00:00:00Z'
      const locals = await operations.taskReadStates(owner, registered)
      const unique = <T extends { key: string }>(rows: T[]) => {
        const index = new Map<string, T | null>()
        for (const row of rows) index.set(row.key, index.has(row.key) ? null : row)
        return index
      }
      const theirs = unique(states as Array<{ key: string; id: number; unread: boolean }>)
      const localRead: number[] = []
      const remoteRead: number[] = []
      for (const [key, ours] of unique(locals)) {
        const remote = theirs.get(key)
        if (!ours || !remote) continue
        if (ours.unread && !remote.unread) localRead.push(ours.id)
        if (!ours.unread && remote.unread) remoteRead.push(remote.id)
      }
      if (localRead.length) await operations.markRead(owner, registered, localRead, true)
      return { localChanged: localRead.length > 0, remoteRead }
    }
    if (action === 'ack') {
      await sql`DELETE FROM desktop_task_notice_outbox WHERE owner=${owner} AND mutation_id=${mutationId}`.execute(tx)
      return null
    }
    const { rows: [next] } = await sql<QueuedNotice>`SELECT mutation_id,title,content,created_at
      FROM desktop_task_notice_outbox WHERE owner=${owner} ORDER BY sequence LIMIT 1`.execute(tx)
    return next ? { ...next, created_at: utc(next.created_at).replace(' ', 'T') } : null
  })
}
