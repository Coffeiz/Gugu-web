import type { Pool, PoolClient, QueryResultRow } from 'pg'
import type { Usage } from '@gugu/core/agent'
import { connectionFailed } from '@gugu/database/postgres/transaction'
import { recordAgentUsage, type AgentUsageConfig } from '../agent/run/usage.js'
import { addUtcDaysToDateKey, dateKeyInTimeZone, startOfDateKeyInTimeZone } from '../../shared/date-time.js'

export interface DesktopQuotaSettings {
  readonly defaultLimit6h: number | null
  readonly defaultLimitWeekly: number | null
  readonly serverTimezone: string
}

interface DesktopQuotaRow extends QueryResultRow {
  quota_window_started_at: Date | string | null
  token_limit_6h: number | null
  token_limit_weekly: number | null
}

function numeric(value: number | string | null): number {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

function validTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone }).format(0)
    return timezone
  } catch {
    return 'UTC'
  }
}

function resolveLimit(userLimit: number | null, defaultLimit: number | null): number | null {
  if (userLimit === -1) return null
  return userLimit ?? defaultLimit
}

function timestamp(value: Date | string | null): Date | null {
  if (value === null) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

async function readDesktopPlatformQuota(
  client: Pick<Pool, 'query'>,
  settings: DesktopQuotaSettings,
  ownerId: string,
) {
  const { rows: [user] } = await client.query<DesktopQuotaRow>(
    'SELECT quota_window_started_at, token_limit_6h, token_limit_weekly FROM users WHERE id = $1',
    [ownerId],
  )
  if (!user) throw new Error('用户不存在')

  const instant = new Date()
  const windowStarted = timestamp(user.quota_window_started_at)
  const activeWindow = windowStarted !== null
    && instant.getTime() < windowStarted.getTime() + 6 * 60 * 60 * 1000
  const timeZone = validTimezone(settings.serverTimezone)
  const today = dateKeyInTimeZone(instant, timeZone)
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  const weekStart = startOfDateKeyInTimeZone(addUtcDaysToDateKey(today, -((weekday + 6) % 7)), timeZone)
  const { rows: [usage] } = await client.query<{ used_6h: string; used_weekly: string }>(
    `SELECT COALESCE(SUM(tokens_in::bigint + tokens_out::bigint) FILTER (WHERE created_at >= $2), 0) AS used_6h,
            COALESCE(SUM(tokens_in::bigint + tokens_out::bigint) FILTER (WHERE created_at >= $3), 0) AS used_weekly
     FROM agent_usage WHERE user_id = $1 AND is_byok = false`,
    [ownerId, activeWindow ? windowStarted : null, weekStart],
  )
  return {
    used_6h: activeWindow ? numeric(usage?.used_6h ?? 0) : 0,
    limit_6h: resolveLimit(user.token_limit_6h, settings.defaultLimit6h),
    used_weekly: numeric(usage?.used_weekly ?? 0),
    limit_weekly: resolveLimit(user.token_limit_weekly, settings.defaultLimitWeekly),
  }
}

async function limitDesktopUsage(client: PoolClient, ownerId: string, usage: Usage, settings: DesktopQuotaSettings): Promise<Usage> {
  if (!(usage.input || usage.output || usage.cacheRead || usage.cacheWrite)) return usage
  const { rows: [user] } = await client.query<DesktopQuotaRow>(
    'SELECT token_limit_6h FROM users WHERE id = $1 FOR UPDATE', [ownerId],
  )
  if (!user) throw new Error('账号不存在')
  const limit = resolveLimit(user.token_limit_6h, settings.defaultLimit6h)
  if (limit === null) return usage
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 2147483647) throw new TypeError('桌面模型用量上限无效')
  const { rows: [window] } = await client.query<{ started: Date }>(
    `UPDATE users SET quota_window_started_at = CASE WHEN quota_window_started_at IS NULL
       OR quota_window_started_at <= clock_timestamp() - interval '6 hours' THEN clock_timestamp()
       ELSE quota_window_started_at END WHERE id = $1 RETURNING quota_window_started_at AS started`, [ownerId])
  const { rows: [used] } = await client.query<{ total: string }>(
    `SELECT coalesce(sum(tokens_in::bigint + tokens_out::bigint), 0)::text AS total FROM agent_usage
     WHERE user_id = $1 AND is_byok = false AND created_at >= $2`, [ownerId, window!.started])
  const total = Number(used!.total)
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('桌面模型历史用量无效')
  const remaining = Math.max(0, limit - total)
  if (usage.input + usage.output <= remaining) return usage
  const input = Math.min(usage.input, remaining)
  return { ...usage, input, output: remaining - input }
}

export class DesktopModelQuotaExceeded extends Error {
  readonly statusCode = 429
  constructor() { super('服务器模型用量已达上限，或已有账号推理正在进行') }
}

export function createDesktopPlatformQuota(pool: Pick<Pool, 'connect'>, settings: DesktopQuotaSettings) {
  // 会话锁只串行同一账号的桌面调用，避免并发读到同一份剩余额度。
  const active = new Set<string>()
  return async (owner: string, config: AgentUsageConfig) => {
    if (active.has(owner) || active.size >= 4) throw new DesktopModelQuotaExceeded()
    active.add(owner)
    let client: PoolClient | undefined
    let locked = false
    let discard = false
    let closed = false
    const key = 'desktop-platform-usage:' + owner
    async function close() {
      if (closed) return
      closed = true
      const connection = client
      client = undefined
      try {
        if (connection && locked) await connection.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [key])
      } catch { discard = true }
      finally { connection?.release(discard); active.delete(owner) }
    }
    try {
      client = await pool.connect()
      // 获取锁的结果未知时销毁连接，避免把可能持锁的连接归还池。
      discard = true
      locked = (await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked', [key])).rows[0]!.locked
      discard = false
      if (!locked) throw new DesktopModelQuotaExceeded()
      const quota = await readDesktopPlatformQuota(client, settings, owner)
      if ((quota.limit_6h !== null && quota.used_6h >= quota.limit_6h)
        || (quota.limit_weekly !== null && quota.used_weekly >= quota.limit_weekly)) throw new DesktopModelQuotaExceeded()
      return {
        remaining: Math.min(quota.limit_6h === null ? Infinity : quota.limit_6h - quota.used_6h,
          quota.limit_weekly === null ? Infinity : quota.limit_weekly - quota.used_weekly),
        async record(usage: Usage, estimated = false) {
          const connection = client
          if (!connection) return
          try {
            await connection.query('BEGIN')
            const accountedUsage = await limitDesktopUsage(connection, owner, usage, settings)
            await recordAgentUsage(connection, { ownerId: owner, sessionId: '', runId: '' }, accountedUsage, config, [], [], estimated ? 'desktop_estimated' : 'desktop')
            await connection.query('COMMIT')
          } catch (error) {
            if (!connectionFailed(error)) await connection.query('ROLLBACK').catch(() => {})
            throw error
          }
        },
        close,
      }
    } catch (error) {
      await close()
      throw error
    }
  }
}
