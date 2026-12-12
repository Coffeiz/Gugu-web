import { createHash } from 'node:crypto'
import { sql, type Kysely } from 'kysely'
import { dataContext } from '../contracts/index.js'
import { databaseTime, nowUtc, utc, type Clock } from '../data/codec.js'

export const NOTIFICATION_HISTORY_LIMIT = 1000

type Backend = 'sqlite' | 'postgres'
type Notice = { source?: string; id: number; title: string; content: string; color: string; created_at: string; unread?: boolean | number }
const columns = sql`n.id,n.title,n.content,n.color`
const iso = (value: string) => utc(value).replace(' ', 'T')

/** 用户可见通知及个人已读、清除状态；身份与注册时间由 Host 提供。 */
export function createKyselyNotificationOperations<DB>(db: Kysely<DB>, backend: Backend, clock: Clock = nowUtc) {
  function viewer(rawOwner: string, registered: Date | string) {
    const owner = dataContext(rawOwner).ownerId
    return { owner, storedOwner: backend === 'sqlite' ? owner.replaceAll('-', '') : owner,
      registered: databaseTime(registered instanceof Date ? registered.toISOString() : registered, backend) }
  }
  const now = () => databaseTime(clock(), backend)
  const newest = backend === 'sqlite' ? sql`id DESC` : sql`created_at DESC,id DESC`
  // PG 驱动默认将 timestamptz 转成 Date，会丢失毫秒之后的精度。
  const createdAt = backend === 'postgres'
    ? sql`to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') || '+00:00'`
    : sql`n.created_at`
  const history = (v: ReturnType<typeof viewer>, fields = sql``) => sql`SELECT ${fields}(r.id IS NULL) AS unread,
        ROW_NUMBER() OVER (PARTITION BY (n.created_by='scheduled_task') ORDER BY n.created_at DESC,n.id DESC) AS rank
        FROM site_notifications n
        LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=${v.storedOwner}
        LEFT JOIN notification_dismissals d ON d.notification_id=n.id AND d.user_id=${v.storedOwner}
        WHERE (n.target='all' OR n.target=${v.owner}) AND n.created_at>=${v.registered} AND n.persist=TRUE AND d.id IS NULL`
  return {
    async list(rawOwner: string, registered: Date | string, limit: number, before?: number, unreadOnly = false) {
      const v = viewer(rawOwner, registered)
      const result = await sql<Notice>`SELECT * FROM (${history(v, sql`${columns},${createdAt} AS created_at,
        CASE WHEN n.created_by='scheduled_task' THEN 'scheduled_task' ELSE 'system' END AS source,`)}) history
        WHERE rank<=${NOTIFICATION_HISTORY_LIMIT}
        ${before === undefined ? sql`` : sql`AND id<${before}`}
        ${unreadOnly ? sql`AND unread=TRUE` : sql``}
        ORDER BY ${newest} LIMIT ${Math.max(1, Math.min(limit, NOTIFICATION_HISTORY_LIMIT * 2))}`.execute(db)
      return result.rows.map(row => ({ id: Number(row.id), source: row.source, title: row.title, content: row.content, color: row.color, time: iso(row.created_at), unread: Boolean(row.unread) }))
    },
    async taskReadStates(rawOwner: string, registered: Date | string) {
      const v = viewer(rawOwner, registered)
      // 以原始时刻和正文匹配发布前已同步的通知。只返回指纹和状态。
      const projection = backend === 'postgres'
        ? sql`to_char(n.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') || ':' ||
            encode(sha256(convert_to(n.title,'UTF8')),'hex') || ':' ||
            encode(sha256(convert_to(n.content,'UTF8')),'hex') AS key`
        : sql`n.title,n.content,n.created_at`
      const { rows } = await sql<{ id: number; unread: boolean | number; key?: string; title?: string; content?: string; created_at?: string }>`
        SELECT n.id, (r.id IS NULL) AS unread, ${projection}
        FROM site_notifications n
        LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=${v.storedOwner}
        WHERE n.target=${v.owner} AND n.created_at>=${v.registered} AND n.persist=TRUE
          AND n.created_by='scheduled_task'
        ORDER BY n.created_at DESC,n.id DESC LIMIT ${NOTIFICATION_HISTORY_LIMIT}`.execute(db)
      const hash = (value: string) => createHash('sha256').update(value).digest('hex')
      return rows.map(row => ({ id: Number(row.id), unread: Boolean(row.unread),
        key: row.key ?? [new Date(iso(row.created_at!)).toISOString(), hash(row.title!), hash(row.content!)].join(':') }))
    },
    async countUnread(rawOwner: string, registered: Date | string, systemOnly = false) {
      const result = await sql<{ count: string | number }>`SELECT COUNT(*) AS count
        FROM (${history(viewer(rawOwner, registered), sql`n.created_by,`)}) history
        WHERE rank<=${NOTIFICATION_HISTORY_LIMIT} AND unread=TRUE
        ${systemOnly ? sql`AND created_by<>'scheduled_task'` : sql``}`.execute(db)
      return Number(result.rows[0]!.count)
    },
    async latestBubble(rawOwner: string, registered: Date | string) {
      const v = viewer(rawOwner, registered)
      const result = await sql<Notice>`SELECT ${columns} FROM site_notifications n
        LEFT JOIN notification_reads r ON r.notification_id=n.id AND r.user_id=${v.storedOwner}
        LEFT JOIN notification_dismissals d ON d.notification_id=n.id AND d.user_id=${v.storedOwner}
        WHERE (n.target='all' OR n.target=${v.owner}) AND n.created_at>=${v.registered} AND n.bubble=TRUE
          AND (n.bubble_expire_at IS NULL OR n.bubble_expire_at>${now()}) AND r.id IS NULL AND d.id IS NULL
        ORDER BY n.created_at DESC LIMIT 1`.execute(db)
      const row = result.rows[0]
      return { bubble: row ? { id: Number(row.id), title: row.title, content: row.content, color: row.color } : null }
    },
    async markRead(rawOwner: string, registered: Date | string, ids: number[] | null, visibleOnly = false) {
      const v = viewer(rawOwner, registered), timestamp = now()
      if (visibleOnly) {
        if (ids?.length === 0) return 0
        const result = await sql`INSERT INTO notification_reads(user_id,notification_id,read_at)
          SELECT ${v.storedOwner},n.id,${timestamp} FROM site_notifications n
          WHERE (n.target='all' OR n.target=${v.owner}) AND n.created_at>=${v.registered}
            AND (n.persist=TRUE OR (n.bubble=TRUE AND (n.bubble_expire_at IS NULL OR n.bubble_expire_at>${timestamp})))
            AND NOT EXISTS (SELECT 1 FROM notification_dismissals d WHERE d.user_id=${v.storedOwner} AND d.notification_id=n.id)
            ${ids ? sql`AND n.id IN (${sql.join(ids)})` : sql``}
          ON CONFLICT(user_id,notification_id) DO NOTHING RETURNING id`.execute(db)
        return result.rows.length
      }
      // 兼容既有 Python/Host：显式 ID 只约束当前用户的 read 行，不筛选通知可见性。
      const result = ids?.length
        ? await sql`INSERT INTO notification_reads(user_id,notification_id,read_at) VALUES ${sql.join(ids.map(id => sql`(${v.storedOwner},${id},${timestamp})`))} ON CONFLICT(user_id,notification_id) DO NOTHING RETURNING id`.execute(db)
        : await sql`INSERT INTO notification_reads(user_id,notification_id,read_at)
          SELECT ${v.storedOwner},n.id,${timestamp} FROM site_notifications n WHERE (n.target='all' OR n.target=${v.owner}) AND n.created_at>=${v.registered}
          ON CONFLICT(user_id,notification_id) DO NOTHING RETURNING id`.execute(db)
      return result.rows.length
    },
    async clear(rawOwner: string, registered: Date | string, id?: number) {
      const v = viewer(rawOwner, registered)
      const result = await sql`INSERT INTO notification_dismissals(user_id,notification_id,dismissed_at)
        SELECT ${v.storedOwner},n.id,${now()} FROM site_notifications n WHERE (n.target='all' OR n.target=${v.owner}) AND n.created_at>=${v.registered} AND n.persist=TRUE
          AND n.created_by<>'scheduled_task' ${id === undefined ? sql`` : sql`AND n.id=${id}`}
        ON CONFLICT(user_id,notification_id) DO NOTHING RETURNING id`.execute(db)
      return result.rows.length
    },
  }
}

/** 调用方在 SQLite 写事务内同时保存提醒与清理旧记录。 */
export async function recordLocalTaskNotice<DB>(tx: import('kysely').Transaction<DB>, rawOwner: string, title: string, content: string) {
  const owner = dataContext(rawOwner).ownerId
  await sql`INSERT INTO site_notifications(title,content,color,target,bubble,persist,created_by,created_at)
    VALUES(${title.slice(0, 200)},${content},'#7b7fb2',${owner},FALSE,TRUE,'scheduled_task',${databaseTime(nowUtc(), 'sqlite')})`.execute(tx)
  await sql`DELETE FROM site_notifications WHERE id IN (
    SELECT id FROM site_notifications WHERE target=${owner} AND created_by='scheduled_task'
    ORDER BY id DESC LIMIT -1 OFFSET ${NOTIFICATION_HISTORY_LIMIT})`.execute(tx)
}

/** PostgreSQL 每个目标与分类串行写入，保留最新记录及相应的已读状态。 */
export async function withNotificationRetention<T, Client extends {
  query(text: string, values: unknown[]): Promise<unknown>
}>(client: Client, target: string, source: 'system' | 'scheduled_task', write: (client: Client) => Promise<T>) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [target, source])
  const result = await write(client)
  await client.query(`DELETE FROM site_notifications WHERE id IN (
    SELECT id FROM site_notifications WHERE target=$1 AND persist=TRUE AND (created_by='scheduled_task')=$2
    ORDER BY created_at DESC,id DESC OFFSET $3)`, [target, source === 'scheduled_task', NOTIFICATION_HISTORY_LIMIT])
  return result
}
