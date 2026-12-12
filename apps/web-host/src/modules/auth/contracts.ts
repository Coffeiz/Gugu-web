import type { PublicUserRecord } from './session/token.js'
import type { RateLimitHandler } from './rate-limit.js'
import type { UserUsageTrends } from './usage-trends.js'
import type { createWebOnlineDevices } from './session/online-devices.js'

export interface UserAuthOptions {
  secret: string
  isSessionRevoked?: (token: string) => Promise<boolean>
  tokenExpiresMinutes?: number
  lookupUser: (userId: string) => Promise<PublicUserRecord | null>
  isDataReplacementWriteLocked?: (ownerId: string) => Promise<boolean>
  markUserActive?: (userId: string) => Promise<void>
  authenticateCredentials?: (username: string, password: string) => Promise<PublicUserRecord | null>
  recordLogin?: (userId: string) => Promise<void>
  rateLimit?: RateLimitHandler
  revokeUserSessions?: (userId: string) => Promise<void>
  publishAuthStateChanged?: (userId: string) => Promise<unknown>
  getUsageTrends?: (ownerId: string, days: number) => Promise<UserUsageTrends>
  onlineDevices?: ReturnType<typeof createWebOnlineDevices>
}
