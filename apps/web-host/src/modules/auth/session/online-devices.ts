import { createHmac } from 'node:crypto'
import { onlineDevicePlatformSchema, onlineDevicesSchema } from '@gugu/auth/contracts'
import { parseCookieHeader } from '../../../http/cookies.js'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { CoreError } from '@gugu/core'
import type { RedisLeaseCommands } from '../../../adapters/cache/redis-events.js'
import { extractUserToken, verifyUserToken } from './token.js'

const windowSeconds = 300
const pageSize = 50
const script = `
local now = tonumber(ARGV[1])
local deadline = now - tonumber(ARGV[2]) * 1000
local entries = redis.call('HGETALL', KEYS[1])
local rows = {}
local previousPlatform
local current = ARGV[3]
for i=1,#entries,2 do
  local key = entries[i]
  local row = cjson.decode(entries[i+1])
  if row.seen < deadline then
    redis.call('HDEL', KEYS[1], key)
  elseif key == current then
    previousPlatform = row.platform
  else
    row.current = false
    table.insert(rows, row)
  end
end
local row = cjson.decode(ARGV[4])
if row.platform == cjson.null and previousPlatform then row.platform = previousPlatform end
row.seen = now
row.current = true
redis.call('HSET', KEYS[1], current, cjson.encode(row))
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
if ARGV[5] == '' then return 1 end
table.sort(rows, function(a, b)
  if a.seen ~= b.seen then return a.seen > b.seen end
  return a.key < b.key
end)
table.insert(rows, 1, row)
local items = {}
local offset = tonumber(ARGV[5])
for i=offset+1,math.min(#rows, offset + tonumber(ARGV[6])) do
  local item = rows[i]
  item.seen = nil
  item.key = nil
  table.insert(items, item)
end
return cjson.encode({total=#rows, items=items})
`

export function createWebOnlineDevices(redis: Pick<RedisLeaseCommands, 'eval'>, secret: string) {
  return async (request: FastifyRequest, reply: FastifyReply, page?: number) => {
    const token = extractUserToken({
      method: request.method, authorization: request.headers.authorization, cookie: request.headers.cookie,
      csrfHeader: typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : undefined,
    })
    const identity = verifyUserToken(token, secret)
    // 仅用于在线列表。短期标识跨登录复用，不参与鉴权，也不按共享 IP 合并设备。
    let key = identity.deviceId
    if (!key) {
      const cookie = parseCookieHeader(request.headers.cookie).get('gugu_presence')
      const browser = cookie && /^[a-f0-9]{64}$/u.test(cookie)
        ? cookie : createHmac('sha256', secret).update('presence:' + token).digest('hex')
      const secure = request.protocol === 'https' || String(request.headers['x-forwarded-proto']).split(',')[0]?.trim().toLowerCase() === 'https'
      reply.header('set-cookie', `gugu_presence=${browser}; Max-Age=${windowSeconds}; Path=/api/v1/auth; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`)
      key = 'web:' + browser
    }
    const now = new Date()
    const rawPlatform = onlineDevicePlatformSchema.safeParse(request.headers['x-gugu-desktop-platform'])
    const row = {
      key,
      client: identity.deviceId ? 'desktop' : 'web',
      device_id: identity.deviceId ?? null,
      platform: identity.deviceId && rawPlatform.success ? rawPlatform.data : null,
      last_seen_at: now.toISOString(),
    }
    try {
      const result = await redis.eval(script, 1, `auth:presence:${identity.userId}:${identity.securityVersion}`,
        String(now.getTime()), String(windowSeconds), key, JSON.stringify(row),
        page === undefined ? '' : String((page - 1) * pageSize), String(pageSize))
      if (page === undefined) return
      if (typeof result !== 'string') throw new Error('在线设备数据无效')
      const data = JSON.parse(result)
      return onlineDevicesSchema.parse({
        page, page_size: pageSize, total: data.total,
        items: (page - 1) * pageSize >= data.total ? [] : data.items,
      })
    } catch {
      throw new CoreError('storage_error', '无法读取在线设备')
    }
  }
}
