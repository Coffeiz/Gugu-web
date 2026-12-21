import { onScopeDispose, ref, watch } from 'vue'
import { useSearchAccess, type FileHit } from '@/services/searchAccess'
import { accountBoundaryEpoch } from '@/utils/accountBoundary'

/** 同一轮的两路结果独立交付，防抖期间也禁止上轮回写。 */
export function useProgressiveSearch(delay: number, clear: () => void) {
  const access = useSearchAccess()
  const loading = ref(false)
  const partial = ref(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined

  function reset() {
    clearTimeout(timer)
    controller?.abort()
    controller = undefined
    loading.value = partial.value = false
    clear()
  }

  function search<T>(queries: string[], references: boolean,
    business: (signal: AbortSignal, streaming: boolean) => Promise<T>,
    receive: (data: T) => void, append: (hits: FileHit[]) => void) {
    reset()
    controller = new AbortController()
    const { signal } = controller
    loading.value = true
    timer = setTimeout(async () => {
      const stream = access?.streamFiles
      const run = async (job: () => Promise<void>) => {
        try { await job() }
        catch { if (!signal.aborted) partial.value = true }
      }
      await Promise.all([
        run(async () => {
          const data = await business(signal, !!stream)
          if (!signal.aborted) receive(data)
        }),
        run(async () => {
          if (!queries.length || !stream) return
          await stream(queries, references, signal, batch => {
            if (signal.aborted) return
            if (batch.partial) partial.value = true
            if (batch.items.length) append(batch.items)
          })
        }),
      ])
      if (!signal.aborted) loading.value = false
    }, delay)
  }
  watch(accountBoundaryEpoch, reset, { flush: 'sync' })
  onScopeDispose(reset)
  return { search, reset, loading, partial }
}
