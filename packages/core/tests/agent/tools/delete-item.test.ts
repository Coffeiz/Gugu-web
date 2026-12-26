import { describe, expect, it } from 'vitest'
import {
  dedupeDeleteItemTargets, deleteItemInputSchema, deleteItemParameters, describeDeleteItemTargets, normalizeDeleteItemTargets,
} from '../../../src/agent/tools/files/delete-item.js'
import {
  projectDeleteInputSchema, projectDeleteParameters, describeProjectDeleteTargets,
} from '../../../src/agent/tools/projects/delete-project.js'

type SchemaLike = { oneOf?: unknown; properties?: Record<string, unknown> }

describe('删除工具共享契约', () => {
  it('单个目标需要 path 与 kind，批量目标用 items 数组', () => {
    expect(deleteItemInputSchema.safeParse({ kind: 'file', path: '/personal/甲.txt' }).success).toBe(true)
    expect(deleteItemInputSchema.safeParse({ kind: 'folder', path: '/personal/资料' }).success).toBe(true)
    expect(deleteItemInputSchema.safeParse({ items: [{ kind: 'file', path: '/personal/甲.txt' }] }).success).toBe(true)
    expect(deleteItemInputSchema.safeParse({ path: '/personal/甲.txt' }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ kind: 'file' }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ kind: 'file', path: '/personal/甲.txt', items: [] }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ kind: 'file', path: '/personal/甲.txt', extra: 1 }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ items: [{ kind: 'file', path: '/a' }, { kind: 'file' }] }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ items: Array.from({ length: 51 }, () => ({ kind: 'file', path: '/a' })) }).success).toBe(false)
  })

  it('归一化与去重保留调用方顺序', () => {
    expect(normalizeDeleteItemTargets({ kind: 'file', path: '/a' })).toEqual([{ kind: 'file', path: '/a' }])
    expect(normalizeDeleteItemTargets({ items: [{ kind: 'folder', path: '/b' }, { kind: 'file', path: '/a' }] }))
      .toEqual([{ kind: 'folder', path: '/b' }, { kind: 'file', path: '/a' }])
    expect(dedupeDeleteItemTargets([{ kind: 'file', path: '/a' }, { kind: 'folder', path: '/a' }, { kind: 'file', path: '/b' }]))
      .toEqual([{ kind: 'file', path: '/a' }, { kind: 'file', path: '/b' }])
  })

  it('参数 Schema 与摘要由两端共用', () => {
    const parameters = deleteItemParameters() as unknown as SchemaLike
    expect(parameters.oneOf).toEqual([{ required: ['kind', 'path'] }, { required: ['items'] }])
    expect(describeDeleteItemTargets([{ kind: 'file', path: '/a' }], '系统废纸篓')).toContain('系统废纸篓')
    const batch = describeDeleteItemTargets([{ kind: 'file', path: '/a' }, { kind: 'folder', path: '/b' }])
    expect(batch).toContain('1 个文件和 1 个文件夹')
    // 批量确认必须让用户看到具体路径，而不只是计数。
    expect(batch).toContain('/a')
    expect(batch).toContain('/b')
  })

  it('批量请求不得夹带单个目标字段', () => {
    expect(deleteItemInputSchema.safeParse({ kind: 'file', items: [{ kind: 'file', path: '/a' }] }).success).toBe(false)
    expect(deleteItemInputSchema.safeParse({ path: '/a', items: [{ kind: 'file', path: '/a' }] }).success).toBe(false)
  })
})

describe('项目删除共享契约', () => {
  it('project_id、project 与 project_ids 三选一且批量不重复', () => {
    expect(projectDeleteInputSchema.safeParse({ project_id: 7 }).success).toBe(true)
    expect(projectDeleteInputSchema.safeParse({ project: '示例项目' }).success).toBe(true)
    expect(projectDeleteInputSchema.safeParse({ project_ids: [1, 2] }).success).toBe(true)
    expect(projectDeleteInputSchema.safeParse({}).success).toBe(false)
    expect(projectDeleteInputSchema.safeParse({ project_ids: [] }).success).toBe(false)
    expect(projectDeleteInputSchema.safeParse({ project_ids: [1, 1] }).success).toBe(false)
    expect(projectDeleteInputSchema.safeParse({ project_id: 7, project_ids: [1] }).success).toBe(true)
  })

  it('参数 Schema 与摘要覆盖单双项目', () => {
    const parameters = projectDeleteParameters() as unknown as SchemaLike
    expect(Object.keys(parameters.properties ?? {})).toEqual(['project_id', 'project', 'project_ids'])
    expect(describeProjectDeleteTargets([{ id: 1, name: '甲' }])).toContain('甲')
    expect(describeProjectDeleteTargets([{ id: 1, name: '甲' }, { id: 2, name: '乙' }])).toContain('2 个项目')
  })
})
