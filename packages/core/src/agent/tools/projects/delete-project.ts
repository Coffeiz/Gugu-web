import { z } from 'zod'
import type { Json } from '../../../contracts/index.js'

/** 项目删除工具名；Web Host 与桌面端共用同一份模型可见契约。 */
export const PROJECT_DELETE_TOOL_NAME = 'delete_project'

export const PROJECT_DELETE_DESCRIPTION = '确认后将一个或多个项目及其文件移入回收站，可在 30 天内恢复。单项传 project_id 或 project，批量传 project_ids（最多 20 个）；批量删除整体校验，缺失项目不会删除其他项。'

/** 与 Web Host 原有语义一致：project_id 优先于 project，project_ids 用于批量。 */
export const projectDeleteInputSchema = z.object({
  project_id: z.number().int().safe().optional(),
  project: z.string().optional(),
  project_ids: z.array(z.number().int().safe()).min(1).max(20).optional(),
}).strict().refine(value => value.project_id !== undefined || value.project !== undefined || (value.project_ids?.length ?? 0) > 0,
  '项目删除参数必须提供 project_id、project 或 project_ids')
  .refine(value => value.project_ids === undefined || new Set(value.project_ids).size === value.project_ids.length,
    'project_ids 不能重复')

export type ProjectDeleteInput = z.infer<typeof projectDeleteInputSchema>

/** 生成工具参数 Schema，供两端共用同一份模型可见契约。 */
export function projectDeleteParameters(): Json {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      project_id: { type: 'integer', minimum: 1, description: '项目 id' },
      project: { type: 'string', description: '项目名' },
      project_ids: { type: 'array', items: { type: 'integer', minimum: 1 }, uniqueItems: true, minItems: 1, maxItems: 20, description: '批量项目 id' },
    },
  }
}

/** 确认摘要：单个直接给项目名，批量给项目数量与名称列表。 */
export function describeProjectDeleteTargets(projects: readonly { id: number; name: string }[]): string {
  if (projects.length === 1) return `将项目「${projects[0]!.name}」移入回收站（30 天内可恢复）`
  return `将 ${projects.length} 个项目移入回收站（30 天内可恢复）：${projects.map(project => `「${project.name}」`).join('')}`
}
