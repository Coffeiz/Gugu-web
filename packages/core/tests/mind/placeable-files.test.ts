import { describe, expect, it } from 'vitest'
import { buildPlaceableFileSearchQuery, mapGlobalSearchResultToPlaceableReferences } from '../../src/mind/placeable-files.js'

describe('placeable-files 共享文件搜索策略', () => {
  it('统一构造 global_search 查询并将 perType 钳制在 1..20，传 null 时保留完整探测上限', () => {
    expect(buildPlaceableFileSearchQuery('生成式日常', 0)).toEqual({ queries: ['生成式日常'], mode: 'OR', perType: 1 })
    expect(buildPlaceableFileSearchQuery('生成式日常', 5)).toEqual({ queries: ['生成式日常'], mode: 'OR', perType: 5 })
    expect(buildPlaceableFileSearchQuery('生成式日常', 99)).toEqual({ queries: ['生成式日常'], mode: 'OR', perType: 20 })
    expect(buildPlaceableFileSearchQuery('生成式日常', 21, null)).toEqual({ queries: ['生成式日常'], mode: 'OR', perType: 21 })
  })

  it('从 file 分组抽取并编码合法文件引用，跳过无效项并按 limit 截断', () => {
    const result = {
      groups: [
        { type: 'project', items: [{ title: '忽略项目' }] },
        {
          type: 'file',
          items: [
            { title: '世界观.md', path_file: { directoryId: 'project:87', relativePath: '生成式日常/00 世界观.md' } },
            { title: '非法项', path_file: { directoryId: 'personal', relativePath: '../secret.txt' } },
            { title: '说明.md', path_file: { directoryId: 'personal', relativePath: '说明.md' } },
          ],
        },
      ],
    }
    expect(mapGlobalSearchResultToPlaceableReferences(result, 1)).toEqual([
      { id: 'project:87/%E7%94%9F%E6%88%90%E5%BC%8F%E6%97%A5%E5%B8%B8/00%20%E4%B8%96%E7%95%8C%E8%A7%82.md', label: '世界观.md' },
    ])
    expect(mapGlobalSearchResultToPlaceableReferences({}, 5)).toBeNull()
  })
})
