import { useMindAccess } from '@/services/mindAccess'
import { ref, shallowReactive, shallowRef } from 'vue'
import type { MindRefSuggestItem } from '@/services/api'
import { useProgressiveSearch } from '@/composables/useProgressiveSearch'

export function useReferenceSuggest(delay = 180, disk = false, accept?: (item: MindRefSuggestItem) => boolean) {
  const mindApi = useMindAccess()
  const items = shallowRef<MindRefSuggestItem[]>(shallowReactive([]))
  const active = ref(0)
  const { search: start, ...state } = useProgressiveSearch(delay, () => {
    items.value = shallowReactive([])
    active.value = 0
  })

  function append(results: MindRefSuggestItem[]) {
    for (const item of results) if (!accept || accept(item)) items.value.push(item)
  }

  function search(query: string) {
    const text = query.trim()
    start(text && disk ? [text] : [], true,
      (signal, streaming) => mindApi.refSuggest(text, 6, streaming ? 'business' : disk, signal),
      append, hits => append(hits.map(({ kind, id, title, subtitle }) => ({ type: kind, id, label: title, subtitle }))))
  }

  function move(delta: number) {
    if (items.value.length) active.value = (active.value + delta + items.value.length) % items.value.length
  }

  return { items, active, search, move, ...state }
}
