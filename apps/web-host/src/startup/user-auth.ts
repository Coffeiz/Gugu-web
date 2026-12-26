import { revokeUserSessions } from '@gugu/auth/postgres'
import { Pool } from 'pg'
import { type RedisEventPublisher } from '../adapters/cache/redis-events.js'
import { createUserRepository } from '../modules/auth/account/store.js'
import type { UserAuthOptions } from '../modules/auth/contracts.js'
import { createRedisRateLimiter } from '../modules/auth/rate-limit.js'
import { createPostgresUserUsageTrendsReader } from '../modules/auth/usage-trends.js'
import { createPostgresDataReplacementWriteGate } from '../modules/data-portability/gate.js'
import { serverTimezoneSetting } from './settings.js'

export const noRedisEvents: RedisEventPublisher = {
  async publishAuthStateChanged() { return false },
  async bumpContextRevision() { return false },
  async publishResourceChanged() { return false },
  async publishAgentRunChanged() { return false },
}

export function createUserAuth(
  pool: Pool,
  secret: string,
  tokenExpiresMinutes: number,
  redisEvents?: RedisEventPublisher,
  rateLimit = createRedisRateLimiter(null),
): UserAuthOptions {
  return {
    secret,
    tokenExpiresMinutes,
    ...createUserRepository(pool),
    isDataReplacementWriteLocked: createPostgresDataReplacementWriteGate(pool),
    getUsageTrends: createPostgresUserUsageTrendsReader(pool, serverTimezoneSetting()),
    async revokeUserSessions(userId) {
      await revokeUserSessions(pool, userId)
    },
    publishAuthStateChanged: (userId: string) => (redisEvents ?? noRedisEvents).publishAuthStateChanged(userId),
    rateLimit,
  }
}
