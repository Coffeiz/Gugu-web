import { sql, type Kysely } from 'kysely'
import { randomInt, randomUUID } from 'node:crypto'
import { dataContext } from '../../contracts/index.js'
import type { CalendarSyncProvider, CalendarSyncStore, CalendarSyncTarget, ExternalCalendarEvent } from './contracts.js'
import type { AgentEventQuery, AgentSubscriptionEvent } from '../application/event-read.js'

export async function listAgentIcsSubscriptionEvents<DB>(db: Kysely<DB>, backend: 'sqlite' | 'postgres', owner: string, query: AgentEventQuery): Promise<AgentSubscriptionEvent[]> {
  const field = (section: 'start' | 'end', key: 'date' | 'dateTime') => backend === 'postgres'
    ? sql`e.event_json::jsonb -> ${section}::text ->> ${key}::text`
    : sql`json_extract(e.event_json, ${`$.${section}.${key}`})`
  // 与咕咕普通活动和提醒使用同一个日历日期边界。
  const localTime = (section: 'start' | 'end') => backend === 'postgres'
    ? sql`to_char((${field(section, 'dateTime')})::timestamptz AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD HH24:MI:SS')`
    : sql`datetime(${field(section, 'dateTime')}, '+8 hours')`
  const start = sql`COALESCE(${field('start', 'date')}, ${localTime('start')})`
  const endDate = field('end', 'date')
  const endTime = localTime('end')
  const from = query.from ? sql`AND (${endDate} > ${query.from} OR ${endTime} > ${query.from + ' 00:00:00'} OR SUBSTR(${start}, 1, 10) >= ${query.from})` : sql``
  const to = query.to ? sql`AND SUBSTR(${start}, 1, 10) <= ${query.to}` : sql``
  const source = query.subscription ? sql`AND (c.id = ${query.subscription} OR c.label = ${query.subscription})` : sql``
  const limit = query.limit < 0 ? sql`` : sql`LIMIT ${query.limit}`
  const { rows } = await sql<{ event_json: string; subscription_id: string; label: string; local_start: string; local_end: string }>`
    SELECT e.event_json, c.id AS subscription_id, c.label, ${start} AS local_start, COALESCE(${endDate}, ${endTime}) AS local_end
    FROM calendar_sync_events e
    JOIN calendar_sync_calendars s ON s.owner_id = e.owner_id AND s.connection_id = e.connection_id AND s.calendar_id = e.calendar_id
    JOIN calendar_sync_connections c ON c.owner_id = e.owner_id AND c.id = e.connection_id
    WHERE e.owner_id = ${owner} AND c.provider = 'ics' ${source} ${from} ${to}
    ORDER BY local_start, c.id, e.event_id ${limit}`.execute(db)
  return rows.map(row => ({ event: JSON.parse(row.event_json) as ExternalCalendarEvent, subscriptionId: row.subscription_id, label: row.label,
    localStart: row.local_start, localEnd: row.local_end }))
}

function scope(target: CalendarSyncTarget) {
  const owner = dataContext(target.ownerId).ownerId
  return sql`owner_id = ${owner} AND connection_id = ${target.connectionId} AND calendar_id = ${target.calendarId}`
}

export function createCalendarSyncStore<DB>(db: Kysely<DB>) {
  const sync: CalendarSyncStore = {
    async snapshot(target) {
      const { rows } = await sql<{ revision: number; cursor: string | null }>`SELECT revision, cursor
        FROM calendar_sync_calendars WHERE ${scope(target)}`.execute(db)
      const row = rows[0]
      return row ? { revision: row.revision, cursor: row.cursor ?? undefined } : null
    },
    async commit(target, input) {
      const owner = dataContext(target.ownerId).ownerId
      const filter = scope(target)
      return db.transaction().execute(async tx => {
        const claim = await sql<{ revision: number }>`UPDATE calendar_sync_calendars
          SET revision = revision + 1, cursor = ${input.cursor}, synced_at = ${new Date().toISOString()}
          WHERE ${filter} AND revision = ${input.revision} RETURNING revision`.execute(tx)
        if (!claim.rows.length) return false
        if (input.replace) await sql`DELETE FROM calendar_sync_events WHERE ${filter}`.execute(tx)
        for (const change of input.changes) {
          if (change.type === 'delete') {
            await sql`DELETE FROM calendar_sync_events WHERE ${filter} AND event_id = ${change.id}`.execute(tx)
          } else {
            await sql`INSERT INTO calendar_sync_events(owner_id, connection_id, calendar_id, event_id, event_json)
              VALUES (${owner}, ${target.connectionId}, ${target.calendarId}, ${change.event.id}, ${JSON.stringify(change.event)})
              ON CONFLICT (owner_id, connection_id, calendar_id, event_id)
              DO UPDATE SET event_json = excluded.event_json`.execute(tx)
          }
        }
        return true
      })
    },
  }
  return {
    ...sync,
    async readCredential(ownerId: string, connectionId: string) {
      const owner = dataContext(ownerId).ownerId
      const { rows } = await sql<{ sealed_grant: string }>`SELECT sealed_grant FROM calendar_sync_credentials
        WHERE owner_id = ${owner} AND connection_id = ${connectionId}`.execute(db)
      return rows[0]?.sealed_grant
    },
    async addFeed(ownerId: string, label: string, sealedUrl: string, events: readonly ExternalCalendarEvent[]) {
      const owner = dataContext(ownerId).ownerId
      const id = randomUUID()
      await db.transaction().execute(async tx => {
        const now = new Date().toISOString()
        await sql`INSERT INTO calendar_sync_connections(owner_id,id,provider,label)
          VALUES (${owner},${id},'ics',${label})`.execute(tx)
        await sql`INSERT INTO calendar_sync_credentials(owner_id,connection_id,sealed_grant)
          VALUES (${owner},${id},${sealedUrl})`.execute(tx)
        await sql`INSERT INTO calendar_sync_calendars(owner_id,connection_id,calendar_id,label,revision,cursor,synced_at)
          VALUES (${owner},${id},'feed',${label},1,${randomUUID()},${now})`.execute(tx)
        for (const event of events) {
          await sql`INSERT INTO calendar_sync_events(owner_id,connection_id,calendar_id,event_id,event_json)
            VALUES (${owner},${id},'feed',${event.id},${JSON.stringify(event)})`.execute(tx)
        }
      })
      return { id }
    },
    async scanSelectedCalendars(provider: CalendarSyncProvider, after?: CalendarSyncTarget) {
      const cursor = after
        ? sql` AND (s.owner_id, s.connection_id, s.calendar_id) > (${after.ownerId}, ${after.connectionId}, ${after.calendarId})`
        : sql``
      const { rows } = await sql<CalendarSyncTarget>`SELECT s.owner_id AS "ownerId",
        s.connection_id AS "connectionId", s.calendar_id AS "calendarId"
        FROM calendar_sync_calendars s JOIN calendar_sync_connections c
          ON c.owner_id = s.owner_id AND c.id = s.connection_id
        WHERE c.provider = ${provider}${cursor}
        ORDER BY s.owner_id, s.connection_id, s.calendar_id LIMIT 100`.execute(db)
      return rows
    },
    async addConnection(ownerId: string, provider: CalendarSyncProvider, label: string) {
      const owner = dataContext(ownerId).ownerId
      const id = randomUUID()
      await sql`INSERT INTO calendar_sync_connections(owner_id, id, provider, label)
        VALUES (${owner}, ${id}, ${provider}, ${label})`.execute(db)
      return id
    },
    async listConnections(ownerId: string) {
      const owner = dataContext(ownerId).ownerId
      const { rows } = await sql<{ id: string; provider: CalendarSyncProvider; label: string }>`SELECT id, provider, label
        FROM calendar_sync_connections WHERE owner_id = ${owner} ORDER BY label, id`.execute(db)
      return rows
    },
    async selectCalendar(target: CalendarSyncTarget, label: string) {
      const owner = dataContext(target.ownerId).ownerId
      // 重新启用时使用新的初始版本，避免已取消的抓取覆盖新选择。
      const result = await sql<{ calendar_id: string }>`INSERT INTO calendar_sync_calendars(owner_id, connection_id, calendar_id, label, revision)
        SELECT owner_id, id, ${target.calendarId}, ${label}, ${randomInt(1, 2 ** 30)} FROM calendar_sync_connections
        WHERE owner_id = ${owner} AND id = ${target.connectionId}
        ON CONFLICT (owner_id, connection_id, calendar_id) DO UPDATE SET label = excluded.label
        RETURNING calendar_id`.execute(db)
      return result.rows.length > 0
    },
    async unselectCalendar(target: CalendarSyncTarget) {
      const { rows } = await sql<{ calendar_id: string }>`DELETE FROM calendar_sync_calendars
        WHERE ${scope(target)} AND EXISTS (
          SELECT 1 FROM calendar_sync_connections
          WHERE owner_id = ${dataContext(target.ownerId).ownerId} AND id = ${target.connectionId}
            AND provider IN ('google', 'eventkit')
        ) RETURNING calendar_id`.execute(db)
      return rows.length > 0
    },
    async listCalendars(ownerId: string, connectionId: string) {
      const owner = dataContext(ownerId).ownerId
      const { rows } = await sql<{ calendar_id: string; label: string; synced_at: string | null }>`SELECT calendar_id, label, synced_at
        FROM calendar_sync_calendars WHERE owner_id = ${owner} AND connection_id = ${connectionId}
        ORDER BY label, calendar_id`.execute(db)
      return rows
    },
    async listEvents(target: CalendarSyncTarget, after?: string) {
      const cursor = after === undefined ? sql`` : sql` AND event_id > ${after}`
      const { rows } = await sql<{ event_id: string; event_json: string }>`SELECT event_id, event_json FROM calendar_sync_events
        WHERE ${scope(target)}${cursor} ORDER BY event_id LIMIT 501`.execute(db)
      const page = rows.slice(0, 500)
      return {
        events: page.map(row => JSON.parse(row.event_json) as ExternalCalendarEvent),
        nextPage: rows.length > 500 ? page.at(-1)!.event_id : null,
      }
    },
    async removeConnection(ownerId: string, connectionId: string) {
      const owner = dataContext(ownerId).ownerId
      const result = await sql<{ id: string }>`DELETE FROM calendar_sync_connections
        WHERE owner_id = ${owner} AND id = ${connectionId} RETURNING id`.execute(db)
      return result.rows.length > 0
    },
  }
}
