import { CoreError } from '@gugu/core'
import { normalizeCalendarFeedUrl, parseCalendarFeed, pullCalendarSnapshot, readCalendarFeed, type createCalendarSyncStore } from '@gugu/core/calendar'
import { decryptEncryptedString, encryptEncryptedString } from '../../../adapters/security/encrypted-string.js'

export function createWebCalendarFeeds(store: ReturnType<typeof createCalendarSyncStore>, secret: string, open: Parameters<typeof readCalendarFeed>[1]) {
  async function read(url: string, signal: AbortSignal) {
    try {
      const source = await readCalendarFeed(url, open, signal)
      const now = Date.now(), day = 86_400_000
      return parseCalendarFeed(source, {
        from: new Date(now - 60 * day), to: new Date(now + 300 * day), timeZone: 'UTC', signal,
      })
    } catch {
      signal.throwIfAborted()
      throw new CoreError('invalid_request', '无法读取 ICS 订阅，请检查地址和日历内容')
    }
  }

  return {
    async subscribe(ownerId: string, name: string, address: string, signal: AbortSignal) {
      const label = name.trim()
      if (!label || label.length > 120) throw new CoreError('invalid_request', '订阅名称无效')
      const url = normalizeCalendarFeedUrl(address).toString()
      const events = await read(url, signal)
      signal.throwIfAborted()
      return store.addFeed(ownerId, label, encryptEncryptedString(secret, url), events)
    },
    async refresh(ownerId: string, connectionId: string, signal: AbortSignal) {
      const sealed = await store.readCredential(ownerId, connectionId)
      if (!sealed) return 'disconnected' as const
      const url = decryptEncryptedString(secret, sealed)
      if (!sealed.startsWith('gcm1:') || sealed === url) throw new CoreError('storage_error', '无法解密日历订阅地址')
      return pullCalendarSnapshot(store, { ownerId, connectionId, calendarId: 'feed' }, abort => read(url, abort), signal)
    },
  }
}
