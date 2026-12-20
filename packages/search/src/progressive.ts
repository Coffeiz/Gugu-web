import type { SearchFilesystemEntry } from './filesystem.js'

export interface SearchProgress<T> {
  readonly references: boolean
  visit(): void
  skip(): void
  add(key: string, item: T): Promise<void>
}
export interface SearchBatch<T> {
  items: T[]
  scanned: number
  partial: boolean
  done: boolean
}

/** 由消费者拉取。首项立即交付，慢消费者最多积压一批。 */
export async function* searchBatches<T>(signal: AbortSignal, references: boolean,
  produce: (progress: SearchProgress<T>, signal: AbortSignal) => Promise<void>): AsyncGenerator<SearchBatch<T>> {
  const local = new AbortController()
  const abort = AbortSignal.any([signal, local.signal])
  abort.throwIfAborted()
  const seen = new Set<string>()
  let items: T[] = []
  let scanned = 0, partial = false, done = false
  let failure: unknown
  let wake: (() => void) | undefined
  let resume: (() => void) | undefined
  const notify = () => wake?.()
  abort.addEventListener('abort', notify)
  const progress: SearchProgress<T> = {
    references,
    visit() { scanned++ },
    skip() { partial = true },
    async add(key, item) {
      abort.throwIfAborted()
      if (seen.has(key)) return
      seen.add(key)
      items.push(item)
      if (seen.size === 1 || items.length >= 64) {
        notify()
        await new Promise<void>(resolve => { resume = resolve })
        abort.throwIfAborted()
      } else if (items.length === 1) notify()
    },
  }
  void Promise.resolve().then(() => produce(progress, abort)).catch(error => { failure = error; partial = true })
    .finally(() => { done = true; notify() })
  try {
    while (true) {
      abort.throwIfAborted()
      const start = performance.now()
      while (!done && !resume) {
        const delay = (items.length ? 60 : 250) - (performance.now() - start)
        if (delay <= 0) break
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, delay)
          wake = () => { clearTimeout(timer); resolve() }
        })
        wake = undefined
        abort.throwIfAborted()
      }
      if (failure && !items.length) throw failure
      const batch = { items, scanned, partial, done: done && !failure }
      items = []
      yield batch
      if (batch.done) return
      // 消费当前帧期间生产者可能已填满下一帧，先交付它再解除背压。
      if (!items.length) {
        resume?.()
        resume = undefined
      }
    }
  } finally {
    local.abort()
    resume?.()
    abort.removeEventListener('abort', notify)
  }
}

/** 按层遍历。目录可并行读取，命中回调串行执行，避免慢消费者导致批次无限积压。 */
export async function walkSearchTree(signal: AbortSignal,
  read: (path: string) => AsyncIterable<SearchFilesystemEntry>,
  match: (entry: SearchFilesystemEntry) => Promise<void>,
  skip: (error: unknown) => void,
) {
  let level = ['']
  let ticks = 0
  let tail = Promise.resolve()
  while (level.length) {
    signal.throwIfAborted()
    const next: string[] = []
    const queue = level.values()
    async function worker() {
      for (const path of queue) {
        signal.throwIfAborted()
        try {
          for await (const entry of read(path)) {
            if (++ticks % 512 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0))
            signal.throwIfAborted()
            if (entry.kind === 'directory') next.push(entry.relativePath)
            tail = tail.then(async () => {
              signal.throwIfAborted()
              try { await match(entry) } catch (error) { signal.throwIfAborted(); skip(error) }
            })
            await tail
          }
        } catch (error) {
          signal.throwIfAborted()
          skip(error)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, level.length) }, worker))
    level = next
  }
}
