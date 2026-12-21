import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import Fastify from 'fastify'
import { createRedisLeaseCommands } from '../../src/adapters/cache/redis-events.js'
import { createWebOnlineDevices } from '../../src/modules/auth/session/online-devices.js'
import { registerSessionRoutes } from '../../src/modules/auth/session/routes.js'
import { createUserToken } from '../../src/modules/auth/session/token.js'

const redisUrl = process.env.GUGU_WEBUI_TEST_REDIS_URL

test('在线设备按账号隔离，合并同一桌面，校验当前设备和在线时间', {
  skip: !redisUrl && '需要隔离的 Redis',
}, async (t) => {
  const secret = 'synthetic-presence-signing-secret'
  const userId = randomUUID()
  const otherUserId = randomUUID()
  const deviceId = randomUUID()
  const browser = createUserToken(userId, 1, secret)
  const desktop = (time = Date.now()) => createUserToken(userId, 1, secret, time, 60, deviceId)
  const outsider = createUserToken(otherUserId, 1, secret)
  const redis = createRedisLeaseCommands(redisUrl!)
  const app = Fastify()
  t.after(() => app.close())
  registerSessionRoutes(app, {
    secret,
    lookupUser: async (id) => ({
      id, isActive: true, securityVersion: 1, username: 'synthetic-user', displayName: null,
      email: 'synthetic@example.test', avatarUrl: null, createdAt: null, timezone: null,
      emailSubscribed: false, imChannels: [],
    }),
    onlineDevices: createWebOnlineDevices(redis, secret),
  })
  const browserCookie = { cookie: 'gugu_user_access_token=' + browser + '; gugu_user_csrf_token=synthetic-csrf' }
  const list = (headers: Record<string, string>, page = 1) =>
    app.inject({ method: 'GET', url: '/api/v1/auth/online-devices?page=' + page, headers })
  const presence = (headers: Record<string, string>) =>
    app.inject({ method: 'POST', url: '/api/v1/auth/presence', headers })

  assert.equal((await list({})).statusCode, 401)
  assert.equal((await presence(browserCookie)).statusCode, 403)
  assert.equal((await presence({ ...browserCookie, 'x-csrf-token': 'synthetic-csrf' })).statusCode, 204)
  assert.equal((await presence({ authorization: 'Bearer ' + desktop(), 'x-gugu-desktop-platform': 'darwin' })).statusCode, 204)

  const desktopResult = await list({ authorization: 'Bearer ' + desktop() })
  assert.equal(desktopResult.statusCode, 200)
  assert.equal(desktopResult.headers['cache-control'], 'no-store')
  const browserResult = await list(browserCookie)
  assert.equal(browserResult.statusCode, 200)
  const devices = browserResult.json()
  assert.equal(devices.total, 2)
  const presenceCookie = browserResult.cookies.find(item => item.name === 'gugu_presence')
  assert.ok(presenceCookie?.httpOnly)
  const renewed = createUserToken(userId, 1, secret, Date.now() - 10000)
  const nextCookie = 'gugu_user_access_token=' + renewed
  const sameBrowser = await list({ cookie: nextCookie + '; gugu_presence=' + presenceCookie.value })
  assert.equal(sameBrowser.json().total, 2)
  assert.equal(sameBrowser.json().items[0].current, true)
  assert.deepEqual(devices.items.map(({ client, device_id, platform, current }: {
    client: string; device_id: string | null; platform: string | null; current: boolean
  }) => [client, device_id, platform, current]), [
    ['web', null, null, true], ['desktop', deviceId, 'darwin', false],
  ])
  assert.equal(desktopResult.json().items[0].current, true)
  assert.equal((await list({ authorization: 'Bearer ' + outsider })).json().total, 1)
  assert.deepEqual((await list(browserCookie, 2)).json().items, [])
  assert.equal((await list(browserCookie, 0)).statusCode, 422)

  await redis.eval(`
    local row = cjson.decode(redis.call('HGET', KEYS[1], ARGV[1]))
    row.seen = row.seen - 301000
    redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(row))
    return 1
  `, 1, 'auth:presence:' + userId + ':1', deviceId)
  assert.equal((await list(browserCookie)).json().total, 1)
  // 相同 IP 的另一个浏览器没有共享 Cookie，保留独立记录。
  assert.equal((await list({ cookie: nextCookie })).json().total, 2)
})
