import { createHash } from 'node:crypto'
import type { ImConversationScope } from '@gugu/gateway'
import { QQ_FACE_PENDING_MS, QQ_REFERENCE_TTL_SECONDS, type QqEmojiRef } from '@gugu/gateway/qq'
import { createEncryptedDesktopStore, readEncryptedStoreOrReset } from '../../../../auth/store.js'

type Entry = Record<string, unknown>
type Stored = { expires: number; entry: Entry; attachmentOwner?: string; attachments?: Record<number, string> }
type Face = { expires: number; refs: QqEmojiRef[] }
type State = { references: Record<string, Stored>; queued: Record<string, Face>; paired: Record<string, Face> }

export function createDesktopQqReferences(directory: string, encryption: Parameters<typeof createEncryptedDesktopStore>[2], now = Date.now) {
  const store = createEncryptedDesktopStore<State>(directory, 'im-qq-references', encryption, value => {
    const state = value as State
    if (!state || !state.references || !state.queued || !state.paired) throw new Error('QQ 本地引用索引格式无效')
    return state
  }, { onUnreadable: 'reset' })
  let pending: Promise<unknown> = Promise.resolve()
  function access<T>(signal: AbortSignal, mutate: boolean, operation: (state: State, time: number) => T) {
    const result = pending.then(async () => {
      signal.throwIfAborted()
      const state = await readEncryptedStoreOrReset(store, { references: {}, queued: {}, paired: {} })
      const time = now()
      for (const entries of [state.references, state.queued, state.paired])
        for (const key in entries) if (entries[key]!.expires <= time) delete entries[key]
      const value = operation(state, time)
      signal.throwIfAborted()
      if (mutate) await store.write(state)
      return value
    })
    pending = result.catch(() => undefined)
    return result
  }
  const key = (scope: ImConversationScope, id: string) => {
    const prefix = createHash('sha256').update(JSON.stringify([
      scope.ownerId, scope.botId, scope.chatType, scope.chatId, scope.platformUserId,
    ])).digest('hex')
    return prefix + createHash('sha256').update(id).digest('hex')
  }
  // 同群按消息索引读取原文、作者和附件。写入附件及配对表情仍限定原发送者。
  const referenceKey = (scope: ImConversationScope, index: string) =>
    scope.chatType === 'group' && scope.chatId ? key({ ...scope, platformUserId: '' }, index) : key(scope, index)
  function readReference(state: State, scope: ImConversationScope, index: string) {
    return state.references[referenceKey(scope, index)] ?? state.references[key(scope, index)]
  }
  function ownReference(state: State, scope: ImConversationScope, index: string) {
    const stored = readReference(state, scope, index)
    return !stored?.attachmentOwner || stored.attachmentOwner === scope.platformUserId ? stored : undefined
  }
  function cap(entries: Record<string, unknown>, limit: number) {
    const keys = Object.keys(entries)
    const overflow = keys.length - limit
    for (let index = 0; index < overflow; index++) delete entries[keys[index]!]
  }
  return {
    remember(scope: ImConversationScope, index: string, entry: Entry, signal: AbortSignal) {
      return access(signal, true, (state, time) => {
        const id = referenceKey(scope, index)
        const attachments = ownReference(state, scope, index)?.attachments
        delete state.references[id]
        const { content, sender_id, sender_is_bot, sender_name } = entry
        state.references[id] = {
          expires: time + QQ_REFERENCE_TTL_SECONDS * 1000,
          entry: { content, sender_id, sender_is_bot, sender_name },
          attachmentOwner: scope.platformUserId, attachments,
        }
        cap(state.references, 2_000)
      })
    },
    read(scope: ImConversationScope, index: string, signal: AbortSignal) {
      return access(signal, false, state => {
        const stored = readReference(state, scope, index)
        if (!stored) return null
        const indices = Object.keys(stored.attachments ?? {}).map(Number)
        const attachments = Array.from({ length: Math.max(-1, ...indices) + 1 }, () => ({}))
        return { ...stored.entry, attachments }
      })
    },
    rememberAttachments(scope: ImConversationScope, index: string, items: Record<number, string>, signal: AbortSignal) {
      return access(signal, true, state => {
        const source = ownReference(state, scope, index)
        if (source) source.attachments = items
      })
    },
    attachment(scope: ImConversationScope, index: string, fileIndex: number, signal: AbortSignal) {
      return access(signal, false, state => readReference(state, scope, index)?.attachments?.[fileIndex] ?? null)
    },
    queueFace(scope: ImConversationScope, eventId: string, refs: readonly QqEmojiRef[], signal: AbortSignal) {
      return access(signal, true, (state, time) => {
        const id = key(scope, eventId)
        if (!state.queued[id]) state.queued[id] = { refs: [...refs], expires: time + QQ_FACE_PENDING_MS }
        cap(state.queued, 128)
      })
    },
    takeFace(scope: ImConversationScope, eventId: string, signal: AbortSignal) {
      return access(signal, true, (state, time) => {
        const id = key(scope, eventId)
        const existing = state.paired[id]
        if (existing) return existing.refs
        const queued = Object.keys(state.queued).find(item => item.startsWith(id.slice(0, 64)) && state.queued[item]!.refs.length)
        const refs = queued ? state.queued[queued]!.refs : []
        if (queued) state.queued[queued]!.refs = []
        state.paired[id] = { refs, expires: time + 60_000 }
        cap(state.paired, 128)
        return refs
      })
    },
  }
}
