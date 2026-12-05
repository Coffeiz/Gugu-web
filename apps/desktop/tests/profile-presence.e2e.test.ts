import { randomUUID } from 'node:crypto'
import { expect, it } from 'vitest'
import { createRemoteAuthClient } from '@gugu/auth/client'

const origin = process.env.GUGU_NOTIFICATIONS_TEST_ORIGIN

it.skipIf(!origin)('桌面与网页通过 HTTP 共用资料，在线设备限当前账号', async () => {
  const username = 'profile_' + randomUUID().slice(0, 8)
  const password = randomUUID()
  const device = randomUUID()
  const send = (path: string, options: RequestInit = {}) => fetch(origin + '/api/v1/' + path, options)
  const post = (path: string, value: unknown, headers = {}) => send(path, {
    method: 'POST', body: JSON.stringify(value), headers: { 'Content-Type': 'application/json', ...headers },
  })
  expect((await post('auth/register', { username, password, email: username + '@example.test' })).status).toBe(201)
  const client = createRemoteAuthClient()
  const login = { username, password, provider: 'official-saas' as const, server: origin! }
  const { session } = await client.login(login, device)
  const { session: secondSession } = await client.login(login, device)
  const desktop = { Authorization: 'Bearer ' + session.token }
  const web = await post('auth/login', { username, password }, { 'X-Auth-Transport': 'cookie' })
  const cookie = web.headers.getSetCookie().map(value => value.split(';', 1)[0]).join('; ')
  const csrf = /(?:^|; )gugu_saas_csrf=([^;]+)/.exec(cookie)?.[1]
  expect(csrf).toBeTruthy()
  expect((await client.updateProfile(session, '桌面合成名称')).displayName).toBe('桌面合成名称')
  expect((await (await send('auth/me', { headers: { Cookie: cookie } })).json()).displayName).toBe('桌面合成名称')
  const patch = await send('auth/me', {
    method: 'PATCH', headers: { Cookie: cookie, 'X-CSRF-Token': csrf!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName: '网页合成名称' }),
  })
  expect(patch.status).toBe(200)
  expect((await client.restore(session)).displayName).toBe('网页合成名称')
  const reportPresence = (headers: Record<string, string>) => send('auth/presence', { method: 'POST', headers })
  expect((await reportPresence({ ...desktop, 'X-Gugu-Desktop-Platform': 'darwin' })).status).toBe(204)
  expect((await reportPresence(desktop)).status).toBe(204)
  expect((await reportPresence({ Authorization: 'Bearer ' + secondSession.token })).status).toBe(204)
  expect((await reportPresence({ ...desktop, 'X-Gugu-Desktop-Platform': 'unsupported' })).status).toBe(204)
  expect((await reportPresence({ Cookie: cookie, 'X-CSRF-Token': csrf!, 'X-Gugu-Desktop-Platform': 'win32' })).status).toBe(204)
  expect((await send('auth/presence', { method: 'POST', headers: { Cookie: cookie } })).status).toBe(401)
  const another = username + '_other'
  expect((await post('auth/register', { username: another, password, email: another + '@example.test' })).status).toBe(201)
  const other = await client.login({ ...login, username: another }, randomUUID())
  expect((await send('auth/online-devices')).status).toBe(401)
  const online = async (headers: Record<string, string>) => {
    const response = await send('auth/online-devices', { headers })
    expect(response.status).toBe(200)
    return (await response.json()).items
  }
  const rows = await online({ Cookie: cookie })
  expect(rows).toHaveLength(2)
  expect(rows).toEqual(expect.arrayContaining([
    expect.objectContaining({ client: 'desktop', device_id: device, current: false, platform: 'darwin' }),
    expect.objectContaining({ client: 'web', device_id: null, current: true, platform: null }),
  ]))
  expect(rows.every((row: Record<string, unknown>) => !('token_hash' in row) && !('email' in row))).toBe(true)
  expect(await online({ Authorization: 'Bearer ' + other.session.token })).toEqual([
    expect.objectContaining({ client: 'desktop', current: true, platform: null }),
  ])
  const otherRows = await online({ Authorization: 'Bearer ' + other.session.token })
  expect(otherRows[0].device_id).not.toBe(device)
  expect((await send('auth/logout', { method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf! } })).status).toBe(204)
  expect(await online(desktop)).toMatchObject([{ client: 'desktop', device_id: device, current: true }])
}, 20_000)
