export interface GroupedSearchEntry<T> {
  item: T
  index: number
}

export interface SearchListGroup<T> {
  type: string
  label: string
  entries: GroupedSearchEntry<T>[]
}

/** 全站搜索与 @ 引用分类统一排序：项目 → 日历 → 笔记 → 画布 → 技能 → 其他对象 → 文件夹 → 文件。 */
export const SEARCH_TYPE_ORDER: readonly string[] = Object.freeze([
  'project',
  'event',
  'note',
  'canvas_note',
  'skill',
  'client',
  'conversation',
  'mcp',
  'scheduled_task',
  'folder',
  'file',
])

const FILE_TAIL_TYPES = new Set(['folder', 'file'])

export function searchTypeRank(type: string): number {
  const index = SEARCH_TYPE_ORDER.indexOf(type)
  if (index !== -1) return index
  // 未知类型排在文件/文件夹之前，确保文件始终位于末尾。
  return SEARCH_TYPE_ORDER.length - (FILE_TAIL_TYPES.size + 0.5)
}

/** 按统一类型顺序聚合搜索结果并保持每组内顺序与全局原始索引，便于键盘上下导航与统一样式展示。 */
export function groupSearchItems<T>(
  items: readonly T[],
  getType: (item: T) => string,
  getLabel: (type: string) => string,
): SearchListGroup<T>[] {
  const groups = new Map<string, SearchListGroup<T>>()
  items.forEach((item, index) => {
    const type = getType(item)
    let group = groups.get(type)
    if (!group) {
      group = { type, label: getLabel(type), entries: [] }
      groups.set(type, group)
    }
    group.entries.push({ item, index })
  })
  return [...groups.values()].sort((a, b) => searchTypeRank(a.type) - searchTypeRank(b.type))
}

export type FlatSearchRow<T> =
  | { kind: 'label'; key: string; type: string; label: string }
  | { kind: 'item'; key: string; item: T; index: number }

/** 拍平分组标题与条目，供 SearchRows 虚拟滚动在渲染分类标题的同时保持大列表性能。 */
export function flattenSearchGroups<T>(
  groups: readonly SearchListGroup<T>[],
  getItemKey: (item: T, index: number) => string,
): FlatSearchRow<T>[] {
  const rows: FlatSearchRow<T>[] = []
  for (const group of groups) {
    rows.push({ kind: 'label', key: `label:${group.type}`, type: group.type, label: group.label })
    for (const entry of group.entries) {
      rows.push({ kind: 'item', key: `item:${group.type}:${getItemKey(entry.item, entry.index)}`, item: entry.item, index: entry.index })
    }
  }
  return rows
}
