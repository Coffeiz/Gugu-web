import type { Pool, PoolClient } from 'pg'
import type { Usage } from '@gugu/core/agent'
import { connectionFailed } from '@gugu/database/postgres/transaction'
import { createPostgresUserQuotaReader, type UserQuotaSettings } from '../auth/quota/read.js'
import { recordAgentUsage, type AgentUsageConfig } from '../agent/run/usage.js'

export class DesktopModelQuotaExceeded extends Error {
  readonly statusCode = 429
  constructor() { super('服务器模型用量已达上限，或已有账号推理正在进行') }
}

export function createDesktopPlatformQuota(pool: Pick<Pool, 'connect'>, settings: UserQuotaSettings) {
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
      const quota = await createPostgresUserQuotaReader(client, settings, undefined, 'platform')(owner)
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
            await recordAgentUsage(connection, { ownerId: owner, sessionId: '', runId: '' }, usage, config, [], [], estimated ? 'desktop_estimated' : 'desktop')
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
