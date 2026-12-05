import { sql } from 'kysely'
import type { Pool } from 'pg'
import { CoreError, createKyselyPreferenceDocumentStore, parsePreferencePatch, readPreferenceDocument } from '@gugu/core'
import { createPostgresKysely } from '@gugu/database/postgres/kysely'
import { desktopPreferenceSyncKeys, parseSyncedPreferences, type SyncedPreferences } from '@gugu/sync/preferences'
import type { PreferencesStore } from './preferences.js'

const pgChannel = 'gugu_webhost_sync'

export async function notifyWebHostPreferences(pool: Pick<Pool, 'query'>, owner: string) {
  await pool.query('SELECT pg_notify($1, $2)', [pgChannel, owner + ':preferences'])
}

function readShared(data: unknown, timezone: string | null): SyncedPreferences {
  const document = readPreferenceDocument(data)
  const entries = desktopPreferenceSyncKeys.flatMap(key => {
    if (key === 'timezone') return []
    const persisted = key.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase())
    const value = Object.hasOwn(document, persisted) ? document[persisted] : document[key]
    return parseSyncedPreferences({ [key]: value }) ? [[key, value]] : []
  })
  return { ...Object.fromEntries(entries), timezone: parseSyncedPreferences({ timezone }) ? timezone : null }
}

export function createWebHostPreferenceSync(pool: Pool, publish: (owner: string, timezoneChanged: boolean) => Promise<unknown>) {
  const db = createPostgresKysely(pool)
  const documents = createKyselyPreferenceDocumentStore(db, 'postgres')

  async function write<T>(owner: string, store: PreferencesStore, run: (store: PreferencesStore, timezone: string | null,
    setTimezone: (value: string | null) => Promise<void>) => Promise<T>) {
    let timezoneChanged = false
    const result = await db.transaction().execute(async tx => {
      const { rows: [user] } = await sql<{ timezone: string | null }>`
        SELECT timezone FROM users WHERE id=${owner} FOR UPDATE`.execute(tx)
      if (!user) throw new CoreError('not_found', '用户不存在')
      const scoped: PreferencesStore = {
        ...store, ...createKyselyPreferenceDocumentStore(tx, 'postgres'),
        async invalidatePersonalitySnapshots(ownerId) {
          await sql`UPDATE conversation_sessions SET snapshot_expires_at=CURRENT_TIMESTAMP WHERE user_id=${ownerId}`.execute(tx)
        },
      }
      const value = await run(scoped, user.timezone, async timezone => {
        if (timezone === user.timezone) return
        await sql`UPDATE users SET timezone=${timezone} WHERE id=${owner}`.execute(tx)
        timezoneChanged = true
      })
      await sql`SELECT pg_notify(${pgChannel}, ${owner + ':preferences'})`.execute(tx)
      return value
    })
    await publish(owner, timezoneChanged).catch(() => { /* 数据已提交，重连时由 API 补读。 */ })
    return result
  }

  async function timezone(owner: string) {
    const { rows: [user] } = await sql<{ timezone: string | null }>`
      SELECT timezone FROM users WHERE id=${owner}`.execute(db)
    return user?.timezone ?? null
  }

  return {
    timezone,
    async read(owner: string) {
      const [data, zone] = await Promise.all([documents.read(owner), timezone(owner)])
      return readShared(data, zone)
    },
    write,
    patch(owner: string, store: PreferencesStore, input: unknown, initialize: boolean) {
      const patch = parseSyncedPreferences(input)
      if (!patch || !Object.keys(patch).length ||
          Object.keys(patch).some(key => !desktopPreferenceSyncKeys.some(field => field === key)))
        throw new CoreError('invalid_request', '通用设置同步字段无效')
      return write(owner, store, async (scoped, timezone, setTimezone) => {
        const oldData = readPreferenceDocument(await scoped.read(owner))
        const before = readShared(oldData, timezone)
        const delta = initialize ? Object.fromEntries(Object.entries(patch).filter(([key]) => !Object.hasOwn(before, key))) : patch
        const fields = parsePreferencePatch(delta)
        if (Object.keys(fields).length) await scoped.write(owner, { ...oldData, ...fields })
        const nextTimezone = !initialize && patch.timezone !== undefined ? patch.timezone : timezone
        await setTimezone(nextTimezone)
        return readShared({ ...oldData, ...fields }, nextTimezone)
      })
    },
  }
}

export type WebHostPreferenceSync = ReturnType<typeof createWebHostPreferenceSync>
