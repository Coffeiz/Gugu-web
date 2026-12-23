import { dataContext } from '#core-source/contracts/index.js'
import { createSqliteToolConfirmation } from '#core-source/agent/interactions/sqlite-confirmation.js'
import {
  describeProjectDeleteTargets, PROJECT_DELETE_DESCRIPTION, projectDeleteInputSchema, projectDeleteParameters,
} from '#core-source/agent/tools/projects/delete-project.js'
import { resolveProject } from '#core-source/agent/tools/projects/selector.js'
import type { ToolDefinition } from '#core-source/agent/tools/contracts.js'
import type { SqlDataRuntime } from '#core-source/data/runtime.js'
import type { ProjectRecord } from '#core-source/contracts/index.js'

/**
 * 桌面端项目删除：与 Web Host 共用同一份工具契约（delete_project）。
 * 桌面没有文件表，删除由宿主把项目目录移入 .gugu-project-trash 后再软删项目记录。
 */
export function createDesktopProjectDeleteTool(options: {
  core: SqlDataRuntime
  db: SqlDataRuntime['db']
  interactive: boolean
  authorizeWrite: Parameters<typeof createSqliteToolConfirmation>[1]
  hostRequest: (method: string, params: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>
  digest: (value: unknown) => string
}): ToolDefinition {
  const confirmation = createSqliteToolConfirmation(options.db, options.authorizeWrite, 'delete_project')
  const fail = (error: string) => ({ kind: 'completed' as const, successful: false, mutated: false, value: { error } })

  async function readProjects(identityOwnerId: string, ids: readonly number[], signal: AbortSignal) {
    const context = dataContext(identityOwnerId)
    return await options.core.transaction(context, async data => {
      const rows: ProjectRecord[] = []
      for (const id of ids) {
        const project = await data.projects.get(id)
        if (!project) return null
        rows.push(project)
      }
      return rows
    }, { signal })
  }

  /** 宿主删除只保证请求送达；回读项目确认 deleted_at 已置位才算真正删除。 */
  async function confirmDeleted(identityOwnerId: string, id: number, signal: AbortSignal) {
    const context = dataContext(identityOwnerId)
    return await options.core.transaction(context, async data => {
      const project = await data.projects.get(id, true)
      return Boolean(project?.deleted_at)
    }, { signal })
  }

  return {
    definition: { name: 'delete_project', schema: { type: 'function', function: {
      name: 'delete_project', description: PROJECT_DELETE_DESCRIPTION, parameters: projectDeleteParameters(),
    } } },
    effect: 'write', destructive: true, requiresInteraction: true, confirmationReplay: true,
    validate(input) {
      const parsed = projectDeleteInputSchema.safeParse(input)
      return parsed.success ? { success: true, data: parsed.data } : { success: false }
    },
    async execute(input, scope, call) {
      const parsed = projectDeleteInputSchema.safeParse(input)
      if (!parsed.success) return fail('项目删除参数无效')
      const args = parsed.data
      if (!options.interactive) return fail('当前会话无权删除项目')
      if (!await options.authorizeWrite(options.db, scope.identity, scope.signal))
        return fail('当前会话无权删除项目')
      scope.signal.throwIfAborted()
      let ids: number[]
      if (args.project_ids) ids = [...args.project_ids]
      else {
        const resolved = await options.core.transaction(dataContext(scope.identity.ownerId),
          data => resolveProject(data, args), { signal: scope.signal })
        if ('error' in resolved) return fail(resolved.error)
        ids = [resolved.id]
      }
      const projects = await readProjects(scope.identity.ownerId, ids, scope.signal)
      if (!projects) return fail('项目不存在')
      const snapshot = {
        targetsDigest: options.digest(ids),
        versionsDigest: options.digest(projects.map(project => project.version)),
        targetIds: { project_id: ids },
      }
      const argsDigest = options.digest(args)
      if (!scope.resolution) {
        const prepared = await confirmation.gate.prepare(call, scope, argsDigest, snapshot)
        return prepared.ok ? { kind: 'waiting', interaction: prepared.value } : fail('无法申请项目删除确认')
      }
      const confirmed = await confirmation.gate.verify(call, scope, argsDigest, snapshot)
      if (!confirmed.ok || !await options.db.transaction().execute(tx => confirmation.claim(tx, confirmed.value, scope.signal)))
        return fail('项目删除确认已失效或目标已变化')
      const current = await readProjects(scope.identity.ownerId, ids, scope.signal)
      if (!current || options.digest(current.map(project => project.version)) !== snapshot.versionsDigest)
        return fail('项目已变化，请重新确认')
      const results: Array<{ id: number; name: string }> = []
      const failed: Array<{ id: number; name: string; error: string }> = []
      for (const project of current) {
        scope.signal.throwIfAborted()
        try {
          await options.hostRequest('agent.projects.delete',
            {
              id: project.id,
              expected_version: project.version,
              context_id: `agent:${scope.identity.sessionId}:${scope.identity.runId}`.slice(0, 128),
            },
            scope.signal)
        } catch (error) {
          failed.push({ id: project.id, name: project.name, error: error instanceof Error ? error.message : '删除失败' })
          continue
        }
        if (!await confirmDeleted(scope.identity.ownerId, project.id, scope.signal)) {
          failed.push({ id: project.id, name: project.name, error: '删除未生效' })
          continue
        }
        results.push({ id: project.id, name: project.name })
      }
      if (failed.length && !results.length)
        return fail(failed.map(item => `${item.name}：${item.error}`).join('；'))
      return { kind: 'completed', successful: failed.length === 0, mutated: results.length > 0,
        value: { deleted_count: results.length, results, failed,
          summary: describeProjectDeleteTargets(current) } }
    },
  }
}
