import type { Pool, QueryResultRow } from 'pg'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { addUtcDaysToDateKey, dateKeyInTimeZone, startOfDateKeyInTimeZone } from '../../shared/date-time.js'

export interface UserUsageTrends {
  readonly labels: string[]
  readonly tokens_in: number[]
  readonly cache_read: number[]
  readonly cache_write: number[]
  readonly tokens_out: number[]
  readonly total: number
  readonly daily_avg: number
  readonly today: number
  readonly cache_rate: number
}

interface UsageTrendRow extends QueryResultRow {
  created_at: Date | string
  tokens_in: number | string | null
  cache_read: number | string | null
  cache_write: number | string | null
  tokens_out: number | string | null
}

function numeric(value: number | string | null): number {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0
}

function validTimezone(value: string | null, fallback: string): string {
  const candidate = value || fallback
  try {
    new Intl.DateTimeFormat('en', { timeZone: candidate }).format(0)
    return candidate
  } catch {
    return fallback
  }
}

function timestamp(value: Date | string | null): Date | null {
  if (value === null) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date : null
}

export function createPostgresUserUsageTrendsReader(
  pool: Pick<Pool, 'query'>,
  serverTimezone: string,
  now: () => Date = () => new Date(),
): (ownerId: string, days: number) => Promise<UserUsageTrends> {
  return async (ownerId, requestedDays) => {
    const days = Math.max(1, Math.min(Number.isSafeInteger(requestedDays) ? requestedDays : 30, 90))
    const users = await pool.query<{ timezone: string | null } & QueryResultRow>(
      'SELECT timezone FROM users WHERE id = $1',
      [ownerId],
    )
    const user = users.rows[0]
    if (!user) throw new Error('用户不存在')

    const timezone = validTimezone(user.timezone, serverTimezone)
    const today = dateKeyInTimeZone(now(), timezone)
    const startDate = addUtcDaysToDateKey(today, -(days - 1))
    const dateKeys = Array.from({ length: days }, (_, index) => addUtcDaysToDateKey(startDate, index))
    const byDay = new Map<string, number[]>(dateKeys.map((date) => [date, [0, 0, 0, 0]]))
    const rows = await pool.query<UsageTrendRow>(
      `SELECT created_at, tokens_in, cache_read, cache_write, tokens_out
       FROM agent_usage
       WHERE user_id = $1 AND is_byok IS TRUE AND created_at >= $2
       ORDER BY created_at ASC`,
      [ownerId, startOfDateKeyInTimeZone(startDate, timezone)],
    )
    for (const row of rows.rows) {
      const createdAt = timestamp(row.created_at)
      if (!createdAt) continue
      const key = dateKeyInTimeZone(createdAt, timezone)
      const totals = byDay.get(key)
      if (!totals) continue
      totals[0] += numeric(row.tokens_in)
      totals[1] += numeric(row.cache_read)
      totals[2] += numeric(row.cache_write)
      totals[3] += numeric(row.tokens_out)
    }

    const totalsByDay = dateKeys.map((date) => byDay.get(date)!)
    const tokens_in = totalsByDay.map(([value]) => value)
    const cache_read = totalsByDay.map(([, value]) => value)
    const cache_write = totalsByDay.map(([, , value]) => value)
    const tokens_out = totalsByDay.map(([, , , value]) => value)
    const totalInput = tokens_in.reduce((sum, value) => sum + value, 0)
    const totalCache = cache_read.reduce((sum, value) => sum + value, 0)
    const totalCacheWrite = cache_write.reduce((sum, value) => sum + value, 0)
    const totalOutput = tokens_out.reduce((sum, value) => sum + value, 0)
    const total = totalInput + totalCache + totalCacheWrite + totalOutput
    const average = total / days
    const floorAverage = Math.floor(average)
    const remainder = average - floorAverage
    const daily_avg = remainder > 0.5 || (remainder === 0.5 && floorAverage % 2 === 1)
      ? floorAverage + 1
      : floorAverage

    return {
      labels: dateKeys.map((date) => date.slice(5).replace('-', '/')),
      tokens_in,
      cache_read,
      cache_write,
      tokens_out,
      total,
      daily_avg,
      today: tokens_in.at(-1)! + cache_read.at(-1)! + cache_write.at(-1)! + tokens_out.at(-1)!,
      cache_rate: totalInput + totalCache + totalCacheWrite
        ? totalCache / (totalInput + totalCache + totalCacheWrite)
        : 0,
    }
  }
}

export function registerUserUsageTrendsRoute(app: FastifyInstance, options: {
  requireUser: (request: FastifyRequest) => Promise<void>
  ownerIdFromRequest: (request: FastifyRequest) => string
  get: (ownerId: string, days: number) => Promise<UserUsageTrends>
}): void {
  app.get<{ Querystring: { days?: string } }>(
    '/api/v1/auth/usage/trends',
    { preHandler: options.requireUser },
    async (request, reply) => {
      const rawDays = request.query.days
      const normalizedDays = rawDays?.trim()
      const parsedDays = rawDays === undefined
        ? 30
        : normalizedDays && /^[+-]?\d+$/.test(normalizedDays) ? Number(normalizedDays) : Number.NaN
      if (!Number.isSafeInteger(parsedDays)) {
        return reply.code(422).send({ detail: 'days must be an integer' })
      }
      const days = Math.max(1, Math.min(parsedDays, 90))
      return options.get(options.ownerIdFromRequest(request), days)
    },
  )
}
