import { expect, it, vi } from 'vitest'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createRemoteNotificationHandlers } from '../src/main/auth/notifications.js'

it('系统通知离线时复用同一账号快照，重连后刷新并隔离其他账号', async () => {
  let session: RemoteSession = {
    provider: 'official-saas', origin: 'https://gugu.example.test',
    accountId: '9e51a4bf-07e1-4db8-9050-54a8c7356e8d', token: 'synthetic-token',
  }
  const notice = { id: 1, title: '合成通知', content: '示例内容', unread: true, time: '2026-12-05T00:00:00Z' }
  const request = vi.fn<typeof fetch>()
  request.mockResolvedValueOnce(Response.json([notice]))
  const notifications = createRemoteNotificationHandlers({ read: async () => session }, request)[DESKTOP_CHANNELS.remoteNotifications]
  const first = await notifications({ action: 'list' })
  expect(first).toMatchObject({ notices: [notice] })
  expect(await notifications({ action: 'list', cachedOnly: true })).toEqual(first)
  expect(request).toHaveBeenCalledTimes(1)

  request.mockRejectedValueOnce(new TypeError('网络断开'))
  expect(await notifications({ action: 'list' })).toEqual(first)
  request.mockResolvedValueOnce(new Response(null, { status: 503 }))
  expect(await notifications({ action: 'list' })).toEqual(first)

  request.mockResolvedValueOnce(Response.json([{ ...notice, unread: false }]))
  expect(await notifications({ action: 'list' })).toMatchObject({ notices: [{ unread: false }] })

  session = { ...session, accountId: '6dd88b8c-11c2-45a3-bbda-ede90bf2041f', token: 'another-test-token' }
  expect(await notifications({ action: 'list', cachedOnly: true })).toBeNull()
  request.mockRejectedValueOnce(new TypeError('网络断开'))
  await expect(notifications({ action: 'list' })).rejects.toThrow('网络断开')
})
