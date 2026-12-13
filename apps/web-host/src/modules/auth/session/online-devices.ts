import { createHash } from 'node:crypto'
import { onlineDevicePlatformSchema, onlineDevicesSchema } from '@gugu/auth/contracts'
import type { FastifyRequest } from 'fastify'
import { CoreError } from '@gugu/core'
import type { ScheduledTaskRedisCommands } from '../../scheduled-tasks/run/lease.js'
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

export function createWebOnlineDevices(redis: Pick<ScheduledTaskRedisCommands, 'eval'>, secret: string) {
  return async (request: FastifyRequest, page?: number) => {
    const token = extractUserToken({
      method: request.method, authorization: request.headers.authorization, cookie: request.headers.cookie,
      csrfHeader: typeof request.headers['x-csrf-token'] === 'string' ? request.headers['x-csrf-token'] : undefined,
    })
    const identity = verifyUserToken(token, secret)
    const key = identity.deviceId ?? createHash('sha256').update(token).digest('hex')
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
