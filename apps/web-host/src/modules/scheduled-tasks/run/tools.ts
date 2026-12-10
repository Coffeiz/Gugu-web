import type { RunIdentity } from '@gugu/core/agent'
import type { SqlDataRuntime } from '@gugu/core/data'
import { createScheduledTaskGroupMemoryAuthorizer, createScheduledTaskGroupScopeVerifier, createScheduledTaskRunToolPorts, createScheduledOwnerToolDefinitions, createScheduledMcpToolResources, type ScheduledMcpToolsOptions } from '@gugu/core/agent/scenes/task'
import { createKyselyScheduledTaskRunNowReader, hasScheduledEmailAuthorization, type ScheduledTaskExecutionPlan } from '@gugu/core/tasks/execution-read'
import { createAgentSkillRuntimePorts, createBuiltinSkillMetadataReader, createFileSkillDefinitions, isUserSkillBundleEnabled, withFileSkillMetadata, type BuiltinSkillDefinition } from '@gugu/core/skills'
import { createSkillManagementReadTools, createUseSkillTool, type AgentEmailAutomationClaim, type ToolDefinition } from '@gugu/core/tools'

type RunOptions = Pick<Parameters<typeof createScheduledTaskRunToolPorts>[0], 'identity' | 'assertLease'>
  & { task: Pick<ScheduledTaskExecutionPlan, 'id' | 'ownerId' | 'workspaceId' | 'authorizedTools' | 'groupScope' | 'name' | 'payload'> & Partial<Pick<ScheduledTaskExecutionPlan, 'channels'>> }

export function createWebScheduledTaskToolResources(options: {
  core: SqlDataRuntime
  now(): Date
  timezone(identity: RunIdentity): Promise<string>
  ownerResources?: Parameters<typeof createScheduledOwnerToolDefinitions>[2]
  filterConfigured?(names: readonly string[]): readonly string[] | Promise<readonly string[]>
  mcp?: ScheduledMcpToolsOptions
  email?(claim: AgentEmailAutomationClaim, assertLease: RunOptions['assertLease']): ToolDefinition
  skillCatalog?: { builtins: readonly BuiltinSkillDefinition[]; fingerprint(ownerId: string): string; dataRoot?: string }
}) {
  const { core, now, timezone } = options
  const { db, backend } = core
  const readOwned = createKyselyScheduledTaskRunNowReader(db, backend)
  const verifyGroup = createScheduledTaskGroupScopeVerifier(db, backend)
  const verifyGroupMemory = createScheduledTaskGroupMemoryAuthorizer(db, backend)
  const definitions = createScheduledOwnerToolDefinitions(core, { now, timezone }, options.ownerResources)
  const skillCatalog = options.skillCatalog
  const builtinSkillMetadata = skillCatalog ? createBuiltinSkillMetadataReader(skillCatalog.builtins) : undefined
  const skillMetadata = skillCatalog?.dataRoot && builtinSkillMetadata ? withFileSkillMetadata({
    dataRoot: skillCatalog.dataRoot, list: builtinSkillMetadata, mapPath: () => undefined,
  }) : builtinSkillMetadata
  const bindMcp = options.mcp && createScheduledMcpToolResources(core, options.mcp, now)
  return async (run: RunOptions & {
    additionalReadTools?: readonly ToolDefinition[]
    shell?: Parameters<typeof createScheduledTaskRunToolPorts>[0]['shell']
    sendFile?(isCurrent: () => Promise<boolean>): ToolDefinition
  }) => {
    const { task } = run
    const { id, ownerId } = task
    async function isCurrent() {
      const current = await readOwned(ownerId, id)
      return current?.enabled === true && (current.scheduleKind === 'once' || current.endAt === null || current.endAt > now().getTime())
    }
    const enabled = [...(run.additionalReadTools ?? [])]
    if ((skillCatalog && skillMetadata) || bindMcp) {
      if (run.identity.ownerId !== ownerId || run.identity.sessionId !== `scheduled-task:${id}`)
        throw new Error('定时任务工具身份不匹配')
      await run.assertLease()
      if (!await isCurrent()) throw new Error('定时任务工具授权已失效')
    }
    if (skillCatalog && skillMetadata) {
      const isFileSkillEnabled = skillCatalog.dataRoot
        ? (owner: string, slug: string, source?: 'user' | 'clawhub') => isUserSkillBundleEnabled(skillCatalog.dataRoot!, owner, slug, source) : undefined
      const fileSkills = skillCatalog.dataRoot && isFileSkillEnabled ? (await createFileSkillDefinitions({
        dataRoot: skillCatalog.dataRoot, ownerId, mapPath: () => undefined,
        isEnabled: isFileSkillEnabled,
      })).definitions : []
      const skills = await createAgentSkillRuntimePorts({
        ...skillCatalog, ownerId, fileSkills, isFileSkillEnabled,
      })
      enabled.push(createUseSkillTool(skills), ...createSkillManagementReadTools(skillMetadata))
    }
    const email = options.email && task.authorizedTools.includes('send_email') ? {
      tool: options.email(async (tx, candidate, signal) => {
        if (candidate.ownerId !== ownerId || candidate.sessionId !== `scheduled-task:${id}` || candidate.runId !== run.identity.runId)
          return false
        signal.throwIfAborted()
        await run.assertLease()
        if (!await hasScheduledEmailAuthorization(tx, backend, task, now().getTime(), true)) return false
        await run.assertLease()
        return true
      }, run.assertLease),
      isAuthorized: () => hasScheduledEmailAuthorization(db, backend, task, now().getTime()),
    } : undefined
    return createScheduledTaskRunToolPorts({
      identity: run.identity, task, assertLease: run.assertLease, ownerDefinitions: definitions, definitions: enabled, isCurrent, filterConfigured: options.filterConfigured,
      core, email, shell: run.shell, sendFile: run.sendFile?.(isCurrent),
      isGroupScopeCurrent: async () => Boolean(await verifyGroup(task)),
      isGroupMemoryCurrent: async () => Boolean(await verifyGroupMemory(task)),
      mcp: await bindMcp?.(task, run.identity),
    })
  }
}
