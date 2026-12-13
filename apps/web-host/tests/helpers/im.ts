import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { createGatewayBotConfig, type GatewayPlatform } from '../../src/modules/im/gateway/bot-config.js'
import { createRedisScheduledTaskCommands } from '../../src/adapters/cache/redis-events.js'
import { initializeTestDatabase } from './postgres.js'

export async function initializeImDatabase(pool: Pool, owner: string, other: string) {
  await initializeTestDatabase(pool, owner, other)
  for (const [index, source] of ['web', 'qq', 'feishu', 'telegram', 'wechat', 'qq'].entries()) {
    await pool.query(`INSERT INTO conversation_sessions
      (id,user_id,source,context_epoch,snapshot_hash,session_info_hash,snapshot_expires_at)
      VALUES ($1,$2,$3,4,'synthetic-snapshot','synthetic-session',now() + interval '1 day')`,
    [index === 5 ? 9 : index + 1, index === 5 ? other : owner, source])
  }
}

/** 从网关真实读取路径确认数据库中的密文、平台和归属能正确解析。 */
export async function readGatewayCredentials(pool: Pool, secretKey: string, owner: string, platform: GatewayPlatform) {
  const gateway = createGatewayBotConfig({ pool, secretKey, normalizeOwner: value => value, supportedPlatforms: () => [platform] })
  const bots = (await gateway.read()).filter(bot => bot.owner === owner)
  assert.equal(bots.length, 1)
  return bots[0]!.credentials
}

export async function checkExpiry(redisUrl: string, key: string, seconds: number) {
  const ttl = Number(await createRedisScheduledTaskCommands(redisUrl).eval("return redis.call('TTL',KEYS[1])", 1, key))
  assert.ok(ttl > seconds - 20 && ttl <= seconds)
}
