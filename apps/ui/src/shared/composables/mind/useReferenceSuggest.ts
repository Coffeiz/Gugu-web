import { useMindAccess } from '@/services/mindAccess'
import { ref, shallowReactive, shallowRef } from 'vue'
import type { MindRefSuggestItem } from '@/services/api'
import { useProgressiveSearch } from '@/composables/useProgressiveSearch'
import { searchTypeRank } from '@/components/common/content/searchGroups'

export function useReferenceSuggest(delay = 180, disk = false, accept?: (item: MindRefSuggestItem) => boolean) {
  const mindApi = useMindAccess()
  const items = shallowRef<MindRefSuggestItem[]>(shallowReactive([]))
  const active = ref(0)
  const { search: start, ...state } = useProgressiveSearch(delay, () => {
    items.value = shallowReactive([])
    active.value = 0
  })

  function append(results: MindRefSuggestItem[]) {
    const accepted = accept ? results.filter(accept) : results
    if (!accepted.length) return
    const current = items.value[active.value]
    items.value.push(...accepted)
    // 与分组显示顺序保持完全一致，确保键盘上下导航与视觉顺序对齐且不改变当前选中项。
    items.value.sort((a, b) => searchTypeRank(a.type) - searchTypeRank(b.type))
    if (current) {
      const nextIndex = items.value.indexOf(current)
      if (nextIndex >= 0) active.value = nextIndex
    }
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
