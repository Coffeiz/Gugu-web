import type { ConfirmedMemoryTurn, MemoryTurn } from './history.js'
import type { createNativeMemoryHistory } from './native-history.js'

export type MemoryHistoryProgress = { upload: string; download: string; summaries: string }
type Native = ReturnType<typeof createNativeMemoryHistory>
export type MemorySummaryChange = { cursor: string; streamId: string; previous: number; through: number; delta: { summary: string } }

export async function syncMemoryHistory(progress: MemoryHistoryProgress, native: Pick<Native, 'next' | 'confirm' | 'apply' | 'applySummary'>,
  remote: {
    append(turn: MemoryTurn): Promise<{ sequence: number }>
    pull(cursor: string): Promise<ConfirmedMemoryTurn[]>
    summaries(cursor: string): Promise<MemorySummaryChange[]>
  }, save: (progress: MemoryHistoryProgress) => Promise<void>, signal: AbortSignal) {
  const state = { ...progress }
  for (let index = 0; index < 100; index++) {
    signal.throwIfAborted()
    const local = await native.next(state.upload)
    if (!local) break
    const { native: source, ...turn } = local
    const receipt = await remote.append(turn)
    if (!Number.isSafeInteger(receipt.sequence) || receipt.sequence <= 0)
      throw new TypeError('会话同步回执无效')
    await native.confirm(source, receipt.sequence)
    state.upload = source.cursor
    await save({ ...state })
    if (index === 99) return 'more' as const
  }
  for (let index = 0; index < 100; index++) {
    signal.throwIfAborted()
    const turns = await remote.pull(state.download)
    if (!turns.length) break
    for (const turn of turns) {
      if (BigInt(turn.cursor) <= BigInt(state.download)) throw new TypeError('会话同步游标无效')
      if (!await native.apply(turn)) return 'deferred' as const
      state.download = turn.cursor
      await save({ ...state })
    }
    if (index === 99) return 'more' as const
  }
  signal.throwIfAborted()
  const updates = await remote.summaries(state.summaries)
  let deferred = false
  let previousCursor = state.summaries
  for (const update of updates) {
    signal.throwIfAborted()
    if (BigInt(update.cursor) <= BigInt(previousCursor)) throw new TypeError('记忆压缩游标无效')
    previousCursor = update.cursor
    if (!await native.applySummary(update)) deferred = true
    if (!deferred) {
      state.summaries = update.cursor
      await save({ ...state })
    }
  }
  return deferred ? 'deferred' as const : updates.length === 50 ? 'more' as const : 'complete' as const
}
