import { createAgentMindReader, createAgentPlaceableSearch, createSqlMindCanvasReader } from '@gugu/core/mind'
import { createBuiltinSkillMetadataReader, withFileSkillMetadata } from '@gugu/core/skills'
import {
  createCanvasCreationPort, createDurableFileSkillManagementPort, createDurableProjectMutationPort,
  createFileSkillManagementWriteTools, createMcpManagementEditOperations, createNoteWritePort,
  createWorkspaceMutationPort,
} from '@gugu/core/tools'
import { createAgentWorkspaceQueries, createKyselyAgentWorkspaceReader } from '@gugu/core/workspaces'
import { createRedisValueReader } from '../adapters/cache/redis-events.js'
import { createSecurityEventFingerprint } from '../modules/admin/audit.js'
import { createLocalAgentKnowledgeReadStore } from '../modules/agent/rag/knowledge.js'
import { type AgentDispatchLease } from '../modules/agent/run/dispatch.js'
import { createWebAgentCalendarWritePorts } from '../modules/agent/tools/calendar.js'
import { createWebAgentCanvasMutationPorts } from '../modules/agent/tools/canvas.js'
import { createWebAgentConfirmationAuthorization } from '../modules/agent/tools/confirm.js'
import { createWebOwnerAgentKnowledgeReadPort } from '../modules/agent/tools/knowledge/list.js'
import { createLocalAgentKnowledgeWritePort } from '../modules/agent/tools/knowledge/write.js'
import { createProjectFileOverviewPort } from '../modules/agent/tools/overview.js'
import type { SharedOwnerToolOptions } from '../modules/agent/tools/registry.js'
import { createWebAgentScheduledTaskWrites } from '../modules/agent/tools/schedule.js'
import { createMindFileReferenceResolver, createMindFileReferences } from '../modules/mind/file-references.js'
import { readEmailProfile, smtpSettings } from '../modules/scheduled-tasks/delivery/email.js'
import { createPostgresTaskExternal } from '../modules/scheduled-tasks/store.js'
import { createWebAgentSkillMutationAdapter } from '../modules/skills/agent-storage.js'
import { webWorkspaceLocation } from '../modules/workspaces/project-links.js'

import { createHostScheduledTaskQueries } from '@gugu/core/tasks/list'
import type { AgentDependencies } from './agent.js'

export function createWebOwnerTools(options: AgentDependencies) {
  const {
    config, pool, core, publisher, capabilitySkills,
    filesystemAuthorizationConfirmations, projectCreateRuntime, projectUpdateRuntime, publishCanvasChanged, scheduledNotifyImPlatforms,
    userSkillKnownTools, globalSearch, publishCalendarCreate, publishCalendarMutation,
  } = options
  const scheduledTasks = createHostScheduledTaskQueries(core, () => ({
    workspaceSupported: true,
    filesystemAuthorizationEnabled: config.workspaceRuntimeSettings.fullUserSandboxAuthorizationEnabled,
  }))
  const delivery = createPostgresTaskExternal({
    secretKey: config.secretKey,
    async readWechatPrivate(owner) {
      if (!config.redisUrl) return null
      const raw = await createRedisValueReader(config.redisUrl)(`imreach-private:${owner}:wechat`)
      if (!raw) return null
      try {
        const value: unknown = JSON.parse(raw)
        return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
      } catch { return null }
    },
    async revokeConfirmation(owner, summary, identity) {
      await filesystemAuthorizationConfirmations.revoke(owner, summary, identity)
    },
  })
  const agentWorkspaces = createAgentWorkspaceQueries(createKyselyAgentWorkspaceReader(core.db, 'postgres', webWorkspaceLocation))
  const searchMindFiles = createMindFileReferences(pool, config.storageLocalPath)
  const resolveMindFile = createMindFileReferenceResolver(pool, config.storageLocalPath)
  const knowledgeStore = createLocalAgentKnowledgeReadStore(config.storageLocalPath)
  const skillMetadataReady = config.redisUrl ? capabilitySkills.then(definitions => createBuiltinSkillMetadataReader(definitions)) : null
  const ownerResources = {
    projects: projectCreateRuntime,
    search: globalSearch,
    workspaces: agentWorkspaces,
    workspaceMutations: createWorkspaceMutationPort(core),
    fileOverview: createProjectFileOverviewPort(pool, config.storageLocalPath),
    canvases: createSqlMindCanvasReader(core.db, 'postgres'),
    canvasPlaceableSearch: createAgentPlaceableSearch(core.db, 'postgres', searchMindFiles),
    canvasCreation: createCanvasCreationPort(core, publishCanvasChanged),
    notes: createAgentMindReader(core.db, 'postgres', resolveMindFile),
    projectMutations: createDurableProjectMutationPort({
      core,
      runtime: {
        renameProjectDirectory: projectUpdateRuntime.renameProjectDirectory,
        getFileCount: projectUpdateRuntime.getFileCount,
        publishProjectUpdated: projectUpdateRuntime.publishProjectUpdated,
      },
      metadata: identity => ({ undoContextId: `agent:${identity.sessionId}:${identity.runId}`.slice(0, 128) }),
    }),
  } satisfies SharedOwnerToolOptions
  async function commonTools(lease: AgentDispatchLease, timezone: string,
    deleteConfirmation?: Parameters<typeof createWebAgentCalendarWritePorts>[0]['deleteConfirmation'],
    authorize?: () => Promise<boolean>,
    emailAuthorization?: Parameters<typeof createWebAgentScheduledTaskWrites>[1]['emailAuthorization'],
    accessVersion = async () => await authorize?.() ? lease.input.accessVersion : ''): Promise<SharedOwnerToolOptions> {
    const mind = createWebAgentCanvasMutationPorts({
    core,
    resolveFileReference: resolveMindFile,
    publish: async event => {
      if ('entityKind' in event) {
        await publisher.publishResourceChanged({
          ownerId: event.ownerId, resource: 'mind', operation: event.operation,
          entityId: event.entityId, origin: event.origin, mutationId: event.mutationId,
          payload: { kind: event.entityKind, entity: event.entity },
        })
        return
      }
      if (!('operation' in event)) {
        await publisher.publishResourceChanged({
          ownerId: event.ownerId, resource: 'mind', operation: 'create',
          entityId: event.entityId, origin: event.origin, mutationId: event.mutationId,
          payload: { kind: 'note', entity: event.entity },
        })
        return
      }
      const entity = event.entity as Record<string, unknown>
      const kind = 'srcNodeId' in entity || 'src_node_id' in entity ? 'relation'
        : 'canvas_id' in entity ? 'canvas_item' : 'canvas'
      await publisher.publishResourceChanged({
        ownerId: event.ownerId, resource: 'mind', operation: event.operation,
        entityId: event.entityId, origin: event.origin,
        ...('mutationId' in event && event.mutationId ? { mutationId: event.mutationId } : {}),
        payload: { kind, entity },
      })
    },
    publishNote: async event => {
      const nodeId = event.operation === 'delete' ? event.nodeId : event.note.id
      await publisher.publishResourceChanged({
        ownerId: event.ownerId,
        resource: 'mind',
        operation: event.operation,
        entityId: nodeId,
        origin: null,
        payload: { kind: 'note', entity: event.operation === 'delete' ? { id: nodeId } : event.note },
      })
    },
    })
    const authorization = createWebAgentConfirmationAuthorization({ pool, lease, accessVersion })
    const authorizeRunWrite: Parameters<typeof createMcpManagementEditOperations>[1]['authorize'] = async (tx, identity, signal) =>
      (await authorization.authorizeInTransaction(tx, identity, signal))?.endsWith(`:${lease.input.accessVersion}`) === true
    return {
      ...ownerResources,
      publishClientsChanged: ownerId => publisher.publishResourceChanged({ ownerId, resource: 'clients', operation: 'refresh' }),
      skillMetadata: lease.input.source === 'web' && skillMetadataReady ? withFileSkillMetadata({
        dataRoot: config.storageLocalPath, list: await skillMetadataReady,
        mapPath: (_path, slug, source = 'user') => `/skills/${source}/${slug}`,
      }) : await skillMetadataReady ?? undefined,
      ...(core.receipts ? { skillManagement: createFileSkillManagementWriteTools(createDurableFileSkillManagementPort({ core, authorize: authorizeRunWrite,
          adapter: createWebAgentSkillMutationAdapter({ dataRoot: config.storageLocalPath, knownTools: userSkillKnownTools,
            async publish(ownerId) { await publisher.publishResourceChanged({ ownerId, resource: 'skills', operation: 'refresh' }) },
          }),
        })) } : {}),
      knowledge: createWebOwnerAgentKnowledgeReadPort(core, knowledgeStore, { timezone: async () => timezone }),
      ...(process.platform === 'linux' ? {
        knowledgeWrites: createLocalAgentKnowledgeWritePort(core, config.storageLocalPath, knowledgeStore),
      } : {}),
      ...mind,
      ...(lease.input.source === 'im' ? { noteLifecycle: undefined } : {}),
      noteWrites: createNoteWritePort(core, {
        timezone,
        async validateFileReference(owner, id) { return Boolean(await resolveMindFile(owner, id)) },
        async publish(event) {
          await publisher.publishResourceChanged({
            ownerId: event.ownerId, resource: 'mind', operation: event.operation,
            entityId: event.note.id, origin: null, mutationId: event.mutationId,
            payload: { kind: 'note', entity: event.note },
          })
        },
      }),
      scheduledTaskWrites: createWebAgentScheduledTaskWrites(core, {
        writes: options.scheduledTaskWriteOptions,
        emailAuthorization,
        filesystemRevocation: {
          revokeConfirmation: (owner, summary, identity) => filesystemAuthorizationConfirmations.revoke(owner, summary, identity),
          fingerprint: createSecurityEventFingerprint(config.secretKey),
        },
        authorize: authorization.authorizeInTransaction,
        accessVersion: lease.input.accessVersion,
        workers: options.scheduledWorkers(),
        async emailAvailable(ownerId, client) {
          const profile = await readEmailProfile(client ?? pool, ownerId)
          if (!profile?.ownerEmail) return false
          return Boolean(smtpSettings(profile, config.smtp, config.secretKey).host)
        },
        imEnabled: platform => scheduledNotifyImPlatforms().includes(platform),
        async publish(ownerId, operation, entityId) {
          await Promise.all([
            options.refreshScheduledWorkers(),
            publisher.publishResourceChanged({ ownerId, resource: 'scheduled_tasks', operation, entityId, origin: null }),
          ])
        },
      }),
      scheduledTasks: scheduledTasks.tools,
      ...createWebAgentCalendarWritePorts({
        core, pool, lease, delivery, authorize,
        publishCreate: publishCalendarCreate,
        publishUpdate: publishCalendarMutation,
        publishDelete: publishCalendarMutation,
        ...(deleteConfirmation ? { deleteConfirmation } : {}),
      }),
    }
  }
  return { commonTools, ownerResources, agentWorkspaces, knowledgeStore, resolveMindFile, skillMetadataReady }
}
