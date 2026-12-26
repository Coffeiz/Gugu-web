import { encodeFileReferenceId, fileReferenceIdPattern, type FileReferenceDirectory } from '../contracts/file-reference.js'

export interface PlaceableFileReference {
  id: string
  label: string
}

export interface GlobalFileSearchQuery {
  queries: string[]
  mode: 'OR'
  perType: number
}

export type GlobalFileSearchHitLike = {
  title?: unknown
  path_file?: {
    directoryId?: unknown
    relativePath?: unknown
  } | null
}

/** 构造画布可放置文件搜索复用的全局文件搜索参数；默认将 perType 钳制到 1..20，内部探测场景可传 null 保留完整探测上限。 */
export function buildPlaceableFileSearchQuery(query: string, limit: number, maxPerType: number | null = 20): GlobalFileSearchQuery {
  const normalized = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : (maxPerType ?? 20)
  const perType = maxPerType === null ? normalized : Math.min(normalized, maxPerType)
  return { queries: [query], mode: 'OR', perType }
}

/** 从 global_search 文件组结果中统一抽取并编码画布文件引用。 */
export function mapGlobalFileSearchHitsToPlaceableReferences(
  items: readonly unknown[],
  limit: number,
): PlaceableFileReference[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.trunc(limit)) : 0
  const references: PlaceableFileReference[] = []
  for (const raw of items) {
    if (references.length >= max) break
    if (!raw || typeof raw !== 'object') continue
    const item = raw as GlobalFileSearchHitLike
    if (typeof item.title !== 'string') continue
    const file = item.path_file && typeof item.path_file === 'object' ? item.path_file : null
    const directoryId = file?.directoryId
    const relativePath = file?.relativePath
    if ((typeof directoryId !== 'string' && typeof directoryId !== 'number') || typeof relativePath !== 'string') continue
    try {
      const id = encodeFileReferenceId({ directoryId: directoryId as FileReferenceDirectory, relativePath })
      if (fileReferenceIdPattern.test(id)) references.push({ id, label: item.title })
    } catch { continue }
  }
  return references
}

/** 统一从 global_search 返回结构提取 file 分组并转为画布文件引用。 */
export function mapGlobalSearchResultToPlaceableReferences(
  result: unknown,
  limit: number,
): PlaceableFileReference[] | null {
  if (!result || typeof result !== 'object' || !('groups' in result) || !Array.isArray(result.groups)) return null
  const group = result.groups.find(entry => entry && typeof entry === 'object' && 'type' in entry && entry.type === 'file')
  const items = group && 'items' in group && Array.isArray(group.items) ? group.items : []
  return mapGlobalFileSearchHitsToPlaceableReferences(items, limit)
}
