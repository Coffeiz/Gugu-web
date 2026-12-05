import type { Fields } from '#core-source/contracts/index.js'
import { CoreError } from '#core-source/contracts/index.js'
import type { SqlDataRuntime } from '#core-source/data/runtime.js'
import { createNativeMemoryHistory, installNativeMemoryHistory } from '@gugu/sync/memory/native-history'
import { parseMemoryTurn, type ConfirmedMemoryTurn } from '@gugu/sync/memory/history'

export function createDesktopNativeMemoryHistory(core: SqlDataRuntime, ownerId: string) {
  let ready: Promise<void> | undefined
  let upload: { chunks: string[]; bytes: number; expires: number } | undefined

  return async (fields: Fields) => {
    const invalid = () => new CoreError('invalid_request', '会话记忆同步参数无效')
    ready ??= installNativeMemoryHistory(core.db, 'sqlite').catch(error => { ready = undefined; throw error })
    await ready
    const namespace = typeof fields.namespace === 'string' && fields.namespace.length < 4096 ? fields.namespace : ''
    const history = createNativeMemoryHistory(core.db, 'sqlite', ownerId, namespace)
    switch (fields.action) {
      case 'next':
        if (!namespace || typeof fields.cursor !== 'string') throw invalid()
        return history.next(fields.cursor)
      case 'confirm': {
        const turn = fields.native as Parameters<typeof history.confirm>[0] | null
        const sequence = fields.sequence
        if (!turn || typeof turn.streamId !== 'string' || typeof turn.turnId !== 'string' || typeof turn.runId !== 'string'
          || !Number.isSafeInteger(turn.sessionId) || !Number.isSafeInteger(turn.head)
          || typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1) throw invalid()
        await history.confirm(turn, sequence)
        return true
      }
      case 'apply': {
        const { chunk, offset, final } = fields
        if (typeof chunk !== 'string' || chunk.length > 48_000 || typeof offset !== 'number'
          || typeof final !== 'boolean' || !/^[A-Za-z0-9+/]*={0,2}$/u.test(chunk)) throw invalid()
        const now = Date.now()
        if (offset === 0) upload = { chunks: [], bytes: 0, expires: now + 60_000 }
        if (!upload || upload.expires <= now || offset !== upload.bytes || upload.bytes + chunk.length > 2_680_000) throw invalid()
        upload.chunks.push(chunk)
        upload.bytes += chunk.length
        if (!final) return null
        const encoded = upload.chunks.join('')
        upload = undefined
        const raw = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as Partial<ConfirmedMemoryTurn>
        const turn = parseMemoryTurn(raw)
        if (!turn || typeof raw.sequence !== 'number' || !Number.isSafeInteger(raw.sequence)
          || raw.sequence < 1 || typeof raw.cursor !== 'string') throw invalid()
        return history.apply({ ...turn, sequence: raw.sequence, cursor: raw.cursor })
      }
      case 'summary': {
        const value = fields.change as Parameters<typeof history.applySummary>[0] | null
        if (!value || typeof value.streamId !== 'string' || !Number.isSafeInteger(value.through)
          || typeof value.delta?.summary !== 'string' || Buffer.byteLength(value.delta.summary) > 64_000)
          throw invalid()
        return history.applySummary(value)
      }
      case 'pending': return history.pendingCompactions()
      case 'confirmCompaction':
        if (typeof fields.streamId !== 'string' || typeof fields.turnId !== 'string') throw invalid()
        await history.confirmCompaction(fields.streamId, fields.turnId)
        return true
      default: throw invalid()
    }
  }
}
