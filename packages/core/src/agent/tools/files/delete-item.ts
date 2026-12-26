import { z } from 'zod'
import type { Json } from '../../../contracts/index.js'

/** 删除目标类型。文件夹删除包含其全部子项。 */
export const DELETE_ITEM_KINDS = ['file', 'folder'] as const
export type DeleteItemKind = typeof DELETE_ITEM_KINDS[number]

/** 批量删除上限与 permanent_delete 保持一致。 */
export const DELETE_ITEM_BATCH_MAX = 50

const targetSchema = z.object({
  kind: z.enum(DELETE_ITEM_KINDS),
  path: z.string().min(1).max(4096),
}).strict()

/**
 * 单个目标用 path+kind，批量用 items[]；两者互斥。
 * kind 必填，不做推断，避免把目录当文件移入回收站。
 */
export const deleteItemInputSchema = z.object({
  kind: z.enum(DELETE_ITEM_KINDS).optional(),
  path: z.string().min(1).max(4096).optional(),
  items: z.array(targetSchema).min(1).max(DELETE_ITEM_BATCH_MAX).optional(),
}).strict().refine(value => {
  const single = value.path !== undefined && value.kind !== undefined
  const batch = value.items !== undefined
  // 批量请求不得夹带单目标字段；单目标必须 path 与 kind 成对出现。
  const partialSingle = (value.path !== undefined) !== (value.kind !== undefined)
  if (batch) return !single && !partialSingle && value.items!.every(item => item.path && item.kind)
  return single
}, '删除参数必须提供 path 与 kind，或提供 items 数组')

export type DeleteItemInput = z.infer<typeof deleteItemInputSchema>
export interface DeleteItemTarget { kind: DeleteItemKind, path: string }

/** 归一化为统一目标列表；批量项保持调用方给出的顺序。 */
export function normalizeDeleteItemTargets(input: DeleteItemInput): DeleteItemTarget[] {
  if (input.items) return input.items.map(item => ({ kind: item.kind, path: item.path }))
  return [{ kind: input.kind!, path: input.path! }]
}

/** 批量去重；同路径重复项只保留第一次出现。 */
export function dedupeDeleteItemTargets(targets: readonly DeleteItemTarget[]): DeleteItemTarget[] {
  const seen = new Set<string>()
  const result: DeleteItemTarget[] = []
  for (const target of targets) {
    if (seen.has(target.path)) continue
    seen.add(target.path)
    result.push(target)
  }
  return result
}

/** 生成工具参数 Schema，供 Web Host 与桌面端共用同一份模型可见契约。 */
export function deleteItemParameters(): Json {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: [...DELETE_ITEM_KINDS], description: '单个目标类型：file 或 folder。批量时改用 items' },
      path: { type: 'string', minLength: 1, maxLength: 4096, description: '单个目标的路径' },
      items: {
        type: 'array', minItems: 1, maxItems: DELETE_ITEM_BATCH_MAX,
        description: `批量删除目标，最多 ${DELETE_ITEM_BATCH_MAX} 项，每项自带 kind 与 path`,
        items: {
          type: 'object', additionalProperties: false, required: ['kind', 'path'],
          properties: {
            kind: { type: 'string', enum: [...DELETE_ITEM_KINDS] },
            path: { type: 'string', minLength: 1, maxLength: 4096 },
          },
        },
      },
    },
    oneOf: [
      { required: ['kind', 'path'] },
      { required: ['items'] },
    ],
  }
}

/** 确认摘要：单个直接给路径，批量给类型计数并逐项列出路径；回收站名称由宿主按实际实现给出。 */
export function describeDeleteItemTargets(targets: readonly DeleteItemTarget[], place = '回收站'): string {
  if (targets.length === 1) {
    const target = targets[0]!
    return `将${target.kind === 'folder' ? '文件夹及其所有子项' : '文件'}移入${place}：${target.path}`
  }
  const files = targets.filter(target => target.kind === 'file').length
  const folders = targets.length - files
  const listed = targets.slice(0, DELETE_ITEM_BATCH_MAX)
    .map(target => `- ${target.kind === 'folder' ? '文件夹' : '文件'}：${target.path}`).join('\n')
  return `将 ${files} 个文件和 ${folders} 个文件夹移入${place}（含每个文件夹的所有子项）：\n${listed}`
}
