import { expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DESKTOP_CHANNELS } from '@gugu/core/desktop'
import type { RemoteSession } from '@gugu/auth/contracts'
import { createRemoteNotificationCache, createRemoteNotificationHandlers } from '../src/main/modules/auth/notifications.js'
import { createDesktopPreviewEncryption } from '../src/main/platform/preview-directory.js'

it('系统通知离线时复用同一账号快照，重连后刷新并隔离其他账号', async () => {
  const account: RemoteSession = {
    provider: 'managed', origin: 'https://gugu.example.test',
    accountId: '9e51a4bf-07e1-4db8-9050-54a8c7356e8d', token: 'synthetic-token',
  }
  let session: RemoteSession | null = account
  const notice = { id: 1, title: '合成通知', content: '示例内容', unread: true, time: '2026-12-05T00:00:00Z' }
  const request = vi.fn<typeof fetch>()
  request.mockResolvedValueOnce(Response.json([notice]))
  const directory = await mkdtemp(join(tmpdir(), 'gugu-notification-cache-'))
  try {
    const reopen = () => createRemoteNotificationHandlers({ read: async () => session }, request,
      createRemoteNotificationCache(directory, createDesktopPreviewEncryption(directory)))[DESKTOP_CHANNELS.remoteNotifications]
    let notifications = reopen()
    const first = await notifications({ action: 'list' })
    expect(first).toMatchObject({ notices: [notice] })
    const disk = await readFile(join(directory, 'remote-notifications'))
    expect(disk.includes(Buffer.from(notice.content))).toBe(false)
    expect(disk.includes(Buffer.from(account.token))).toBe(false)
    notifications = reopen()
    expect(await notifications({ action: 'list', cachedOnly: true })).toEqual(first)
    expect(request).toHaveBeenCalledTimes(1)

    request.mockRejectedValueOnce(new TypeError('网络断开'))
    expect(await notifications({ action: 'list' })).toEqual(first)
    request.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect(await notifications({ action: 'list' })).toEqual(first)
    request.mockRejectedValueOnce(new TypeError('网络断开'))
    expect(await notifications({ action: 'count', systemOnly: true })).toEqual({ count: 1 })

    request.mockResolvedValueOnce(Response.json([{ ...notice, unread: false }]))
    expect(await notifications({ action: 'list' })).toMatchObject({ notices: [{ unread: false }] })
    expect(await reopen()({ action: 'list', cachedOnly: true })).toMatchObject({ notices: [{ unread: false }] })

    session = { ...account, accountId: '6dd88b8c-11c2-45a3-bbda-ede90bf2041f', token: 'another-test-token' }
    expect(await notifications({ action: 'list', cachedOnly: true })).toBeNull()
    request.mockRejectedValueOnce(new TypeError('网络断开'))
    expect(await notifications({ action: 'list' })).toBeNull()
    session = null
    expect(await notifications({ action: 'list', cachedOnly: true })).toBeNull()
    session = account
    request.mockResolvedValueOnce(new Response(null, { status: 401 }))
    await expect(notifications({ action: 'list' })).rejects.toMatchObject({ code: 'storage_error' })
    expect(await reopen()({ action: 'list', cachedOnly: true })).toBeNull()
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
