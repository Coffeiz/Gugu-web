import assert from 'node:assert/strict'
import test from 'node:test'
import type { Pool } from 'pg'
import { createApp } from '../../src/app.js'
import { createUserToken } from '../../src/modules/auth/session/token.js'
import { createPostgresUserUsageTrendsReader, type UserUsageTrends } from '../../src/modules/auth/usage-trends.js'

interface QueryCall { sql: string; params: unknown[] }

const owner = '00000000-0000-4000-8000-000000000001'

test('BYOK usage trends group the requested window by user timezone and include cache writes', async () => {
  const ownerId = '00000000-0000-4000-8000-000000000099'
  const calls: QueryCall[] = []
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql, params })
      if (sql.includes('SELECT timezone FROM users')) return { rows: [{ timezone: 'Asia/Tokyo' }] }
      return { rows: [
        { created_at: new Date('2026-09-01T15:30:00.000Z'), tokens_in: 100, cache_read: 40, cache_write: 3, tokens_out: 5 },
        { created_at: new Date('2026-09-03T03:00:00.000Z'), tokens_in: 10, cache_read: 0, cache_write: 0, tokens_out: 2 },
      ] }
    },
  } as unknown as Pool
  const reader = createPostgresUserUsageTrendsReader(pool, 'Asia/Shanghai', () => new Date('2026-09-03T12:00:00.000Z'))

  const trends = await reader(ownerId, 3)

  assert.deepEqual(trends, {
    labels: ['09/01', '09/02', '09/03'],
    tokens_in: [0, 100, 10],
    cache_read: [0, 40, 0],
    cache_write: [0, 3, 0],
    tokens_out: [0, 5, 2],
    total: 160,
    daily_avg: 53,
    today: 12,
    cache_rate: 40 / 153,
  })
  assert.equal(calls[1]?.params[0], ownerId)
  assert.equal(calls[1]?.params[1] instanceof Date, true)
  assert.equal((calls[1]?.params[1] as Date).toISOString(), '2026-08-31T15:00:00.000Z')
  assert.match(calls[1]?.sql ?? '', /is_byok IS TRUE/)
})

test('Node Host removes the quota route and protects trend reads and derives the queried owner from the signed user identity', async () => {
  const secret = 'synthetic-test-secret-for-auth-quota'
  const trendCalls: Array<{ ownerId: string; days: number }> = []
  const getUsageTrends = async (ownerId: string, days: number): Promise<UserUsageTrends> => {
    trendCalls.push({ ownerId, days })
    return {
      labels: [], tokens_in: [], cache_read: [], cache_write: [], tokens_out: [],
      total: 0, daily_avg: 0, today: 0, cache_rate: 0,
    }
  }
  const app = createApp({
    appName: 'quota-test',
    async isReady() { return true },
    userAuth: {
      secret,
      async lookupUser(userId) {
        if (userId !== owner) return null
        return {
          id: owner,
          username: 'quota-user',
          displayName: '配额测试用户',
          email: 'quota-user@example.test',
          isActive: true,
          avatarUrl: null,
          createdAt: '2026-11-01T00:00:00.000Z',
          timezone: null,
          emailSubscribed: false,
          imChannels: [],
        }
      },
      getUsageTrends,
    },
  })
  const denied = await app.inject({ method: 'GET', url: '/api/v1/auth/usage/trends' })
  const response = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/quota',
    headers: { authorization: `Bearer ${createUserToken(owner, 1, secret)}` },
  })
  const trends = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/usage/trends?days=3',
    headers: { authorization: `Bearer ${createUserToken(owner, 1, secret)}` },
  })
  const invalidTrends = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/usage/trends?days=3.5',
    headers: { authorization: `Bearer ${createUserToken(owner, 1, secret)}` },
  })
  await app.close()

  assert.equal(denied.statusCode, 401)
  assert.equal(response.statusCode, 404)
  assert.equal(trends.statusCode, 200)
  assert.deepEqual(trendCalls, [{ ownerId: owner, days: 3 }])
  assert.equal(invalidTrends.statusCode, 422)
})
