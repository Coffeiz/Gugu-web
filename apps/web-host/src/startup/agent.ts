import { modelNetwork } from '@gugu/model-gateway'
import { sessionModelChoice } from '../modules/byok/model-catalog.js'
import { createPostgresSessionDelivery } from '../modules/agent/tools/session-delivery.js'
import { imOwnerCanConfirm } from '@gugu/core/agent/scenes/im'
import { createMcpConfirmationPolicy } from '../modules/agent/tools/mcp/ports.js'
import { createImAudioProcessor, videoProcessorPorts, type ImVoiceInput } from '@gugu/gateway/media'
import { createImVoiceTranscriber } from '../modules/im/gateway/media/voice.js'
import { createImVoiceSelection } from '../modules/im/gateway/media/config.js'
import { createOrganizeMailTool, createUnpinMessageTool } from '@gugu/core/tools'
import { createSessionPins, createPostgresAgentSessionDirectoryReader } from '@gugu/core/agent-sessions'
import { createWebScheduledShellBinding } from '../modules/scheduled-tasks/run/shell.js'
import { createWebMailRuntime } from '../modules/mail/runtime.js'
import { sceneAllowsPrompt } from '@gugu/core/agent'
import { createWebProjectWorkspaceBinding, webWorkspaceLocation } from '../modules/workspaces/project-links.js'
import { registerWebSubagentStartup } from '../modules/agent/run/start.js'
import { createWebAgentShell } from '../modules/agent/tools/shell/sandbox.js'
import { createWebSearcherFileAccess } from '../modules/agent/tools/files/searcher.js'
import { createPostgresInteractionActivator } from '../modules/agent/interactions/activate.js'
import { agentDispatchReadyChannel, createAgentInbox, createDelegatedAgentHarness, searcherPreset, createSubagentDeliveryStore, createSubagentService, createSubagentServiceTools } from '@gugu/core/agent'
import type { CanonicalRunContext, RunIdentity } from '@gugu/core/agent'
import { connectProviderHarness } from '@gugu/core/providers'
import { createToolRegistry, createHttpGetTool, createAgentShellTool, createListMailTool } from '@gugu/core/tools'
import { createRedisAgentRunCancellationPort, isWebSubagentParentCancelled } from '../modules/agent/run/cancel.js'
import { createPostgresAgentRunLeasePort } from '../modules/agent/run/lease.js'
import { recordAgentUsage } from '../modules/agent/run/usage.js'
import { mcpServiceReminder } from '@gugu/core/mcp/tool-directory'
import { canvasConfirmationLabels, createPresentFileTool, createSaveAttachmentTool } from '@gugu/core/tools'
import { type SerialWorker } from '../workers/admission.js'
import { createOwnerFileTools } from '../modules/agent/tools/owner.js'
import { createAgentToolBrief } from '@gugu/core/agent/tool-brief'
import type { SharedOwnerToolOptions, ImOwnerToolFactory } from '../modules/agent/tools/registry.js'
import { createWebRuntimeLog } from '../shared/log-files.js'
import { createHash, randomUUID } from 'node:crypto'
import { createNodeProviderTransport, createNodeProviderTransportFactory, isPublicAddress } from '@gugu/model-gateway/node'
import { validateMcpEndpoint } from '@gugu/core/mcp/server-config'
import { createSessionWorkspaceTargetReader } from '@gugu/core/workspaces/shell-target'
import { resolveFileDirectoryRoot } from '../modules/workspaces/files.js'
import { createTerminalWorkspaceMounts, sandboxTarget } from '../modules/terminals/sandbox/mounts.js'
import { AgentRunError, agentPromptPreferenceFields, createFirstTurnTitleWriter, stableJson } from '@gugu/core/agent'
import { ProviderError, ProviderStreamSanitizer, providerErrorMessage, stripThinking } from '@gugu/model-gateway/providers'
import { createPostgresTaskExternal } from '../modules/scheduled-tasks/store.js'
import { createMcpServerConfigLister } from '@gugu/core/mcp/server-list'
import { createMcpSkillToolDirectory } from '../modules/mcp/skill-tool-directory.js'
import { createMcpRuntime } from '../modules/mcp/runtime.js'
import { createMcpSettingsReader } from '../modules/mcp/status.js'
import { createRedisExpiringValueStore, createRedisValueReader } from '../adapters/cache/redis-events.js'
import { createImPlatformSettingsReader } from '../modules/im/settings.js'
import { createConfiguredByokEnvelope, readConfiguredByokMasterKeys } from '../modules/byok/crypto.js'
import { createPostgresAgentEmbeddingSettingsResolver } from '../modules/byok/store.js'
import { createAgentRagEmbeddingTransportFactory } from '../modules/agent/rag/transport.js'
import { createWebAgentSkillDeleteStorage, createWebAgentSkillMutationAdapter } from '../modules/skills/agent-storage.js'
import { createDurableFileSkillDeletePort, createFileSkillDeleteTool, describeFileSkillDeleteTarget, createDurableFileSkillManagementPort, createFileSkillManagementWriteTools } from '@gugu/core/tools'
import { createLocalAgentRememberPort } from '../modules/agent/tools/memory/write.js'
import { filterConfiguredWebAgentTools } from '../modules/agent/tools/registry.js'
import { createAgentSkillRuntimePorts, createBuiltinSkillDefinitions, createFileSkillDefinitions, formatBuiltinSkillIndex, isUserSkillBundleEnabled, withFileSkillMetadata } from '@gugu/core/skills'
import { createBuiltinSkillMetadataReader } from '@gugu/core/skills'
import { createSafeEgressSettingsReader } from '../modules/admin/network.js'
import { Pool, type PoolClient } from 'pg'
import { type SqlDataRuntime } from '@gugu/core/data'
import { createAgentWorkspaceQueries, createKyselyAgentWorkspaceReader } from '@gugu/core/workspaces'
import { createGlobalSearchOperations } from '@gugu/search'
import { type WebUiConfig } from '../config.js'
import { readConfigOverride, resolveConfigOverridePath } from '../adapters/config/config-override-file.js'
import { createRedisLiveSubscription } from '../adapters/cache/redis-live-subscription.js'
import { createAgentMindReader, createAgentPlaceableSearch, createSqlMindCanvasReader } from '@gugu/core/mind'
import { createKnowledgeDeleteTool, createProjectDeleteTool, createCanvasCreationPort, createClientDeletePort, createNoteWritePort, createMcpManagementTool, createMcpManagementCreateOperations, createMcpManagementRemoveOperations, createMcpManagementEditOperations, createScheduledTaskDeleteTool, formatScheduledTaskDeleteSummary, createDurableProjectMutationPort, createWebLinkButtonDeliveryPort, createWorkspaceMutationPort, createUndoLastActionTool } from '@gugu/core/tools'
import { createHostCoreUndoOperations } from '../modules/undo/service.js'
import { createLocalSkillUndoStorage } from '../modules/skills/undo-storage.js'
import { createLocalFileUndoStorage } from '../modules/files/storage/undo.js'
import { createRuntimeUndoTransactionPort } from '@gugu/core/undo'
import { createKyselyScheduledTaskReader, createScheduledTaskQueries } from '@gugu/core/tasks/list'
import { createAgentMemoryVectorSearchFactory } from '../modules/agent/memory/vectors.js'
import { createScheduledTaskContextLoader, scheduledTaskSupportsFileDelivery } from '@gugu/core/agent/scenes/task'
import { createWebScheduledTaskAgentAttempt } from '../modules/scheduled-tasks/run/attempt.js'
import { createWebScheduledTaskContextSources } from '../modules/scheduled-tasks/run/context.js'
import { createWebScheduledTaskToolResources } from '../modules/scheduled-tasks/run/tools.js'
import { readEmailProfile, smtpSettings } from '../modules/scheduled-tasks/delivery/email.js'
import { sanitizeEmailHtml } from '@gugu/core/email/smtp-test'
import { createSmtpTestDelivery } from '../adapters/email/smtp-test-delivery.js'
import { createWebAgentEmailTool } from '../modules/agent/tools/email.js'
import { createPostgresProjectDeleteJournal } from '../modules/undo/journal.js'
import { createOwnerReflectionExtractor } from '../modules/agent/memory/reflection/model.js'
import { createReflectionModelScope } from '../modules/agent/llm/recovery.js'
import { authorizeOwnerReflectionWrite, createPostgresOwnerReflectionSource } from '../modules/agent/memory/reflection/source.js'
import { createOwnerReflectionWork } from '../modules/agent/memory/reflection/work.js'
import { createLocalOwnerReflectionWriter } from '../modules/agent/memory/reflection/write.js'
import { createPostgresWebReflectionIntervals } from '../modules/agent/memory/reflection/intervals.js'
import { createRedisAgentReflectionInbox, createRedisAgentReflectionQueue } from '../modules/agent/memory/reflection/queue.js'
import { createLocalAgentKnowledgeReadStore } from '../modules/agent/rag/knowledge.js'
import { createWebOwnerAgentKnowledgeReadPort } from '../modules/agent/tools/knowledge/list.js'
import { createAgentKnowledgeOverviewLoader } from '../modules/agent/tools/knowledge/list.js'
import { createLocalAgentKnowledgeDeletePort, createLocalAgentKnowledgeWritePort } from '../modules/agent/tools/knowledge/write.js'
import { createAgentImChannelLoader } from '../modules/agent/context/channels.js'
import { createLocalPreferenceTextFiles } from '../modules/preferences/persistence/personality-files.js'
import { createWebCurrentMessageMaterializer, createWebSteeredAttachmentResolver } from '../modules/agent/context/message.js'
import { createWebHistoryImageReplayPort } from '../modules/agent/context/history-images.js'
import { withHistoryImageReferences } from '@gugu/core/agent'
import { formatAgentHistoryMessageTime } from '../modules/agent/context/time.js'
import { createWebAgentReconstructor, createWebAgentRagResources } from '../modules/agent/run/reconstruct.js'
import { createWebLoopScopeTrace } from '../modules/loopscope/trace.js'
import { agentPromptDefaults, readAgentPrompt } from '@gugu/core/agent/context/prompts'
import { createWebAgentPromptReader } from '../modules/agent/context/prompts.js'
import { createWebAgentMcpProductionPorts } from '../modules/agent/tools/mcp/production.js'
import { createWebAgentRunLifecycle } from '../modules/agent/run/lifecycle.js'
import { createConfiguredWebAgentProviderBinding } from '../modules/agent/llm/configured.js'
import { createWebAgentSearchPorts } from '../modules/agent/tools/search.js'
import { createWebAgentCalendarWritePorts } from '../modules/agent/tools/calendar.js'
import { createWebAgentCanvasMutationPorts, createWebAgentCanvasWritePorts } from '../modules/agent/tools/canvas.js'
import { createWebAgentConfirmationAuthorization, createWebAgentToolConfirmation, createWebDelegatedConfirmationAuthorization } from '../modules/agent/tools/confirm.js'
import type { AgentRunBinding } from '@gugu/core/agent'
import { createAgentShellSnapshotReader } from '../modules/agent/sandbox/snapshot.js'
import { createWebAgentScheduledTaskWrites } from '../modules/agent/tools/schedule.js'
import { createPostgresTrustedIntentStore } from '../modules/agent/interactions/intents.js'
import { createTrustedPromptDescriptions } from '../modules/agent/interactions/prompts.js'
import { createAgentInteractionDescription } from '@gugu/core/agent'
import { createPostgresInteractionProjection } from '../modules/agent/interactions/projection.js'
import { createAgentInteractionRespondService } from '../modules/agent/interactions/respond.js'
import { createRedisProviderContinuationStore } from '../modules/agent/run/continuation.js'
import { createPostgresAgentInteractionCommandEffects } from '../modules/agent/interactions/effects.js'
import { createAgentSecretInteractionService } from '../modules/agent/interactions/secret.js'
import { createInteractionResumeEnqueuer } from '../modules/agent/interactions/resume.js'
import { createPostgresSecretInteraction } from '../modules/agent/interactions/secrets.js'
import { createPostgresAgentRunStore } from '../modules/agent/run/store.js'
import { createPostgresAgentExecutionPhaseReader, createPostgresAgentDispatch, decryptAgentDispatchInput, type AgentDispatchLease } from '../modules/agent/run/dispatch.js'
import { bindWebImageGeneration } from '../modules/agent/tools/image-generation.js'
import { createViewMediaTool, withViewMediaReferences } from '../modules/agent/tools/files/media.js'
import { type ProviderRuntimeOptions } from '@gugu/core/providers'
import { adapterFor } from '@gugu/model-gateway/providers'
import { createMindFileReferenceResolver, createMindFileReferences } from '../modules/mind/file-references.js'
import { createWebAgentFilePresentPort } from '../modules/agent/tools/files/present.js'
import { createWebAgentSaveAttachmentPort } from '../modules/agent/tools/files/save.js'
import { createWebAgentRecentAttachmentsPort } from '../modules/agent/tools/files/recent.js'
import { createProjectFileOverviewPort } from '../modules/agent/tools/overview.js'
import { projectAgentRunEvent } from '../modules/agent/run/events.js'
import { createKyselyProjectCreateRuntime } from '@gugu/core/project-create-data'
import {
  createPostgresProjectUpdateRuntime,
  createLocalProjectDirectoryRenamer,
  createProjectPostCommitPublisher,
} from '../modules/projects/update.js'
import { createBorrowedPostgresProjectTrashTransaction } from '../modules/projects/lifecycle/store.js'
import { createLocalProjectTrashStorage } from '../modules/projects/lifecycle/storage.js'
import { createCalendarEventPostCommitPublisher, createCalendarMutationPostCommitPublisher } from '../modules/calendar/publish.js'
import { createPostgresWorkspaceCreator } from '../modules/workspaces/store.js'
import { createPostgresWorkspaceDirectoryOperations } from '../modules/workspaces/directories.js'
import { createWebAgentWorkspaceCreatePort } from '../modules/agent/tools/workspaces/create.js'
import { createWebAgentAskUserAuthorization } from '../modules/agent/tools/ask.js'
import { createWebAgentUndoLastActionPort } from '../modules/agent/tools/undo.js'
import { createAgentToolLabelPicker } from '@gugu/core/agent-sessions'
import { createAgentStateLabelOverrides } from '../modules/agent/sessions/labels.js'
import { extractOfficeText } from '@gugu/core/files/office-text'
import { createWebAgentDiskDownloadTool } from '../modules/agent/tools/files/download.js'
import { createPublicAgentEgress } from '../adapters/network/safe-egress-proxy.js'
import { createRedisAgentCancellationCommands, createRedisLeaseCommands, type RedisEventPublisher } from '../adapters/cache/redis-events.js'
import { createWebAgentLog, writeTimestampedAgentDiagnostic } from '../modules/agent/run/diagnostics.js'
import { createSecurityEventFingerprint } from '../modules/admin/audit.js'
import type { createMindServices } from './mind.js'
import { booleanSetting, objectSetting, serverTimezoneSetting } from './settings.js'
import type { FilesystemAuthorizationConfirmationPort } from '../modules/agent/sandbox/authorization.js'
import type { TaskWriteOptions } from '../modules/scheduled-tasks/store.js'
import type { createWebScheduledAttachmentResources } from '../modules/scheduled-tasks/delivery/files.js'

interface AgentDependencies {
  config: WebUiConfig
  pool: Pool
  core: SqlDataRuntime
  env: NodeJS.ProcessEnv
  publisher: RedisEventPublisher
  capabilitySkills: ReturnType<typeof createBuiltinSkillDefinitions>
  filesystemAuthorizationConfirmations: FilesystemAuthorizationConfirmationPort
  readMcpSettings: ReturnType<typeof createMcpSettingsReader>
  mcpSkillTools: ReturnType<typeof createMcpSkillToolDirectory>
  mcpRuntime: ReturnType<typeof createMcpRuntime>
  projectTrashStorage: ReturnType<typeof createLocalProjectTrashStorage>
  projectDirectoryRenamer: ReturnType<typeof createLocalProjectDirectoryRenamer>
  canRebuildAgentMemoryIndex: () => boolean
  publishPersonalMemoryChanged?: (owner: string) => void
  publishPersonalHistoryChanged?: (owner: string) => void
  delegatePersonalCompaction?: (identity: RunIdentity, throughRun: string) => Promise<boolean>
  bubblewrapRootfs: string | undefined
  shellMounts: ReturnType<typeof createTerminalWorkspaceMounts>
  readAgentShellSnapshot: ReturnType<typeof createAgentShellSnapshotReader>
  projectDeleteJournal: ReturnType<typeof createPostgresProjectDeleteJournal> | undefined
  searchUsageSchemaApplied: boolean
  projectCreateRuntime: ReturnType<typeof createKyselyProjectCreateRuntime>
  publishProjectMutation: ReturnType<typeof createProjectPostCommitPublisher>
  projectUpdateRuntime: ReturnType<typeof createPostgresProjectUpdateRuntime>
  publishCanvasChanged: ReturnType<typeof createMindServices>['publishCanvasChanged']
  scheduledNotifyImPlatforms: ReturnType<typeof createImPlatformSettingsReader>
  workspaceCreate: ReturnType<typeof createPostgresWorkspaceCreator>
  workspaceDirectories: ReturnType<typeof createPostgresWorkspaceDirectoryOperations>
  userSkillKnownTools(owner: string, related: readonly string[]): Promise<ReadonlySet<string>>
  globalSearch: ReturnType<typeof createGlobalSearchOperations>
  resolveEmbeddingSettings: ReturnType<typeof createPostgresAgentEmbeddingSettingsResolver>
  createEmbeddingTransport: ReturnType<typeof createAgentRagEmbeddingTransportFactory>
  publishCalendarCreate: ReturnType<typeof createCalendarEventPostCommitPublisher>
  publishCalendarMutation: ReturnType<typeof createCalendarMutationPostCommitPublisher>
  loopScopeTrace: ReturnType<typeof createWebLoopScopeTrace>
  scheduledAttachments: ReturnType<typeof createWebScheduledAttachmentResources>
  downloadAttachment: Parameters<typeof createWebAgentSaveAttachmentPort>[0]["downloadAttachment"]
  scheduledTaskWriteOptions: TaskWriteOptions
  runAgent: SerialWorker
  scheduledWorkers(): { once: boolean; repeating: boolean }
  refreshScheduledWorkers(): Promise<void>
  readStateLabelOverrides: ReturnType<typeof createAgentStateLabelOverrides>
}

export async function createAgentServices(options: AgentDependencies) {
  const {
    config, pool, core, env,
    publisher, capabilitySkills, filesystemAuthorizationConfirmations, readMcpSettings,
    mcpSkillTools, mcpRuntime, projectTrashStorage, projectDirectoryRenamer,
    canRebuildAgentMemoryIndex, bubblewrapRootfs, shellMounts, readAgentShellSnapshot,
    projectDeleteJournal, searchUsageSchemaApplied,
    projectCreateRuntime,
    publishProjectMutation, projectUpdateRuntime, publishCanvasChanged, scheduledNotifyImPlatforms,
    workspaceCreate, workspaceDirectories,
    userSkillKnownTools, globalSearch, resolveEmbeddingSettings, createEmbeddingTransport,
    publishCalendarCreate, publishCalendarMutation, loopScopeTrace, readStateLabelOverrides,
  } = options
  let bindImSubagentParent: import('../modules/im/gateway/bootstrap.js').ImSubagentParentBinder | undefined
  let wakeImSubagentParent: (() => void) | undefined
  const registerImSubagentParentBinder = (binder: typeof bindImSubagentParent, wake?: () => void) => {
    bindImSubagentParent = binder
    wakeImSubagentParent = wake
  }
  let imOwnerTools: ImOwnerToolFactory | undefined
  let scheduledAttempt: ReturnType<typeof createWebScheduledTaskAgentAttempt> | null = null
  let agentRunLifecycle: ReturnType<typeof createWebAgentRunLifecycle> | null = null
  let readSubagentSnapshot: import('../modules/agent/chat/routes.js').AgentChatService['readSubagentSnapshot']
  let ownerReflectionWork: ReturnType<typeof createOwnerReflectionWork> | undefined
  let agentInteractionRespond: ReturnType<typeof createAgentInteractionRespondService> | null = null
  let agentSecretInteraction: ReturnType<typeof createAgentSecretInteractionService> | null = null
  const runtimeLog = createWebRuntimeLog(config.logFile)
  const agentLog = createWebAgentLog(config.logFile, createSecurityEventFingerprint(config.secretKey))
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
      scheduledTasks: {
        list(identity: import('@gugu/core/agent').RunIdentity, signal: AbortSignal) {
          const queries = createScheduledTaskQueries(createKyselyScheduledTaskReader(core.db, 'postgres'), () => ({
            workspaceSupported: true,
            filesystemAuthorizationEnabled: config.workspaceRuntimeSettings.fullUserSandboxAuthorizationEnabled,
          }))
          return queries.agent(identity.ownerId, signal)
        },
      },
      ...createWebAgentCalendarWritePorts({
        core, pool, lease, delivery, authorize,
        publishCreate: publishCalendarCreate,
        publishUpdate: publishCalendarMutation,
        publishDelete: publishCalendarMutation,
        ...(deleteConfirmation ? { deleteConfirmation } : {}),
      }),
    }
  }
  if (config.redisUrl) {
    const agentRedisUrl = config.redisUrl
    const providerContinuationStore = createRedisProviderContinuationStore(createRedisExpiringValueStore(agentRedisUrl), config.secretKey)
    const overridePath = config.configOverridePath ?? resolveConfigOverridePath(env)
    const readSafeEgress = createSafeEgressSettingsReader(env, overridePath)
    const publicWebEgress = createPublicAgentEgress(readSafeEgress, config.secretKey)
    const override = readConfigOverride(overridePath)
    const agentSettings = objectSetting(override.agent)
    const searchSettings = objectSetting(override.search)
    const memoryEnabled = booleanSetting(undefined, agentSettings.memory_enabled, true)
    const ragEnabled = booleanSetting(undefined, searchSettings.rag_enabled, true)
    const serverTimezone = serverTimezoneSetting()
    const promptRoot = agentPromptDefaults
    const readPrompts = createWebAgentPromptReader(promptRoot)
    if (Object.values(readPrompts()).some(value => !value.trim())) throw new Error('Web Agent 提示词不可用')
    const builtinSkillDefinitions = await capabilitySkills
    await skillMetadataReady
    const isFileSkillEnabled = (owner: string, slug: string, source?: 'user' | 'clawhub') => isUserSkillBundleEnabled(config.storageLocalPath, owner, slug, source)
    const fileSkillDefinitions = (ownerId: string) => createFileSkillDefinitions({
      dataRoot: config.storageLocalPath, ownerId, mapPath: (_path, slug, source = 'user') => `/skills/${source}/${slug}`,
      isEnabled: isFileSkillEnabled,
    })
    const skillIndex = formatBuiltinSkillIndex(builtinSkillDefinitions)
    const redisValues = createRedisValueReader(config.redisUrl)
    const imPlatforms = createImPlatformSettingsReader(env, overridePath)
    const readFileWorkspace = createSessionWorkspaceTargetReader(core.db, 'postgres')
    const providerBinding = await createConfiguredWebAgentProviderBinding({
      pool,
      configPath: overridePath,
      versionSecret: config.secretKey,
      promptRoot,
      environment: env,
      permissionIdentity: 'web-agent-owner-context-v1',
      async readWorkspaceBinding(identity) {
        const target = await readFileWorkspace(identity.ownerId, Number(identity.sessionId), { explicitOnly: true })
        return target ? {
          workspace_id: target.workspaceId, workspace_name: target.workspaceName, kind: target.kind, space: target.space,
          project_id: target.kind === 'project' ? target.projectId : null,
          project_name: target.kind === 'project' ? target.projectName : null,
          directory_id: target.kind === 'directory' ? target.directoryId : null,
          directory_name: target.kind === 'directory' ? target.directoryName : null,
        } : null
      },
      contextPolicy: () => ({ loadOwnerContext: true, memoryEnabled }),
    })
    const confirmationKeys = await readConfiguredByokMasterKeys(env)
    const confirmationVersionText = env.CREDENTIALS_MASTER_KEY_VERSION ?? '1'
    const confirmationVersion = Number(confirmationVersionText)
    const trustedIntents = confirmationKeys[String(confirmationVersion)]
      ? createPostgresTrustedIntentStore(version => confirmationKeys[String(version)] ?? '', confirmationVersion)
      : null
    const trustedPrompts = createTrustedPromptDescriptions({
      loadIntent: (client, identity, request) => trustedIntents
        ? trustedIntents.loadIntent(client, identity, request)
        : Promise.resolve(null),
      createConfirmation: (ownerId, summary, identity, ttlMinutes) => filesystemAuthorizationConfirmations
        .createPending(ownerId, summary, identity, ttlMinutes),
      filesystemAuthorizationEnabled: () => config.workspaceRuntimeSettings.fullUserSandboxAuthorizationEnabled,
    })
    const interactionActivation = {
      ...createAgentInteractionDescription(trustedPrompts),
      ...(readMcpSettings().enabled === true ? {
        async cancelPendingSecrets(client: PoolClient, identity: import('@gugu/core/agent').RunIdentity) {
          await client.query(`UPDATE mcp_secret_inputs SET status='cancelled', encrypted_payload='', payload_nonce='', encrypted_data_key=''
            WHERE user_id=$1 AND session_id=$2 AND status IN ('pending_choice','awaiting_secret')`, [identity.ownerId, identity.sessionId])
        },
      } : {}),
    }
    function ownerAuthorization(lease: AgentDispatchLease, imAuthorize?: () => Promise<boolean>) {
      const accessVersion = async (identity: RunIdentity) => imAuthorize
        ? await imAuthorize() ? lease.input.accessVersion : ''
        : providerBinding.accessVersion(identity, lease.input.source === 'web' ? lease.input.model : undefined)
      const authorization = createWebAgentConfirmationAuthorization({ pool, lease, accessVersion })
      const authorizeRunWrite: Parameters<typeof createMcpManagementEditOperations>[1]['authorize'] = async (tx, identity, signal) =>
        (await authorization.authorizeInTransaction(tx, identity, signal))?.endsWith(`:${lease.input.accessVersion}`) === true
      return { ...authorization, accessVersion, authorizeRunWrite }
    }
    const makeConfirmation = (lease: AgentDispatchLease, action: string, imAuthorize?: () => Promise<boolean>) => {
      if (!trustedIntents) return undefined
      const authorization = ownerAuthorization(lease, imAuthorize)
      const labels: Record<string, string> = {
        delete_event: '软删除日历事件及其提醒，可在当前会话撤销',
        delete_client: '删除联系人，此操作不可恢复',
        ...canvasConfirmationLabels,
      }
      return createWebAgentToolConfirmation({
        pool, intents: trustedIntents, lease, action, imOwnerAuthorized: Boolean(imAuthorize),
        authorize: authorization.authorize,
        authorizeInTransaction: authorization.authorizeInTransaction,
        async describe(_binding, snapshot) {
          if (action === 'generate_image' || action === 'call_mcp_tool' || action === 'organize_mail' || action === 'unpin_message' || action === 'send_email' || action === 'delete_knowledge' || action === 'update_mcp_server' || action === 'add_mcp_server'
            || action === 'session_send' || action === 'permanent_delete'
            || action === 'delete_item' || action === 'restore_item'
            || action === 'create_scheduled_task' || action === 'update_scheduled_task' || action === 'shell') {
            if (!snapshot.displaySummary) throw new Error('操作确认摘要不可用')
            return { summary: snapshot.displaySummary, ...(action === 'send_email' && lease.input.source === 'web' && snapshot.emailCompose
              ? { emailCompose: snapshot.emailCompose } : {}) }
          }
          if (action === 'delete_project') {
            const ids = snapshot.targetIds?.project_id
            if (!ids?.length) throw new Error('项目删除确认目标无效')
            const result = await pool.query<{ name: string }>(
              'SELECT name FROM projects WHERE user_id=$1 AND deleted_at IS NULL AND id=ANY($2::int[]) ORDER BY id',
              [_binding.ownerId, [...ids]],
            )
            if (result.rows.length !== ids.length) throw new Error('项目删除确认目标已变化')
            const names = Array.from(result.rows.slice(0, 10).map(row => row.name).join('、').replace(/[\p{Cc}\p{Cf}]/gu, ' ')).slice(0, 420).join('')
            return { summary: `将把 ${ids.length} 个项目（${names}）及其关联文件移入回收站，并停用关联日历提醒` }
          }
          if (action === 'delete_client') {
            const ids = snapshot.targetIds?.client_id
            if (!ids?.length) throw new Error('联系人删除确认目标无效')
            const result = await pool.query<{ id: number; name: string }>(
              'SELECT id,name FROM clients WHERE user_id=$1 AND id=ANY($2::int[]) ORDER BY id',
              [_binding.ownerId, [...ids]],
            )
            if (result.rows.length !== ids.length) throw new Error('联系人删除确认目标已变化')
            const names = result.rows.map(row => row.name)
            const visible = names.slice(0, 10).join('、') + (names.length > 10 ? `等 ${names.length} 个` : '')
            return { summary: `将删除联系人：${visible}，共 ${names.length} 个，此操作不可恢复` }
          }
          if (action === 'delete_skill') {
            const ids = snapshot.targetRefs?.skill
            if (ids?.length !== 1) throw new Error('技能删除确认目标无效')
            return { summary: await describeFileSkillDeleteTarget(config.storageLocalPath, _binding.ownerId, { id: ids[0] }, snapshot) }
          }
          if (action === 'delete_scheduled_task') {
            const ids = snapshot.targetIds?.task_id
            if (!ids?.length) throw new Error('定时任务删除确认目标无效')
            const result = await pool.query<{ name: string }>(
              'SELECT name FROM scheduled_tasks WHERE user_id=$1 AND event_id IS NULL AND id=ANY($2::int[]) ORDER BY id',
              [_binding.ownerId, [...ids]],
            )
            if (result.rows.length !== ids.length) throw new Error('定时任务删除确认目标已变化')
            return { summary: formatScheduledTaskDeleteSummary(result.rows) }
          }
          const targets = Object.entries({ ...snapshot.targetIds, ...snapshot.targetRefs }).map(([kind, ids]) =>
            `${kind}：${ids.length ? ids.join('、') : '级联内容'}`).join('；')
          const summary = `${labels[action] ?? '执行受保护操作'}。目标：${targets}`
          return { summary }
        },
      })
    }
    function ownerMcpManagement(lease: AgentDispatchLease, imAuthorize?: () => Promise<boolean>) {
      const mcpRemoveConfirmation = makeConfirmation(lease, 'remove_mcp_server', imAuthorize)
      const mcpUpdateConfirmation = makeConfirmation(lease, 'update_mcp_server', imAuthorize)
      const mcpCreateConfirmation = makeConfirmation(lease, 'add_mcp_server', imAuthorize)
      const mcpCrypto = createConfiguredByokEnvelope(env)
      const { authorizeRunWrite } = ownerAuthorization(lease, imAuthorize)
      const validateMcpToolEndpoint = (endpoint: string) => validateMcpEndpoint(endpoint, isPublicAddress)
      return createMcpManagementTool({
        list: createMcpServerConfigLister(core.db),
        decrypt: mcpCrypto.decrypt,
        enabled: () => readMcpSettings().enabled === true,
        state: (owner, id) => mcpRuntime.state(owner, id),
        testConnection: mcpRuntime.testConnection,
      }, mcpRemoveConfirmation ? createMcpManagementRemoveOperations(core, {
        crypto: mcpCrypto, maxTools: () => readMcpSettings().max_tools_per_server,
      }, {
        confirmation: mcpRemoveConfirmation,
        invalidate: (owner, id) => mcpRuntime.invalidate(owner, id),
      }) : undefined, core.receipts ? createMcpManagementEditOperations(core, {
        decrypt: mcpCrypto.decrypt,
        authorize: authorizeRunWrite,
        async afterCommit(owner, id, enabled, signal) {
          await mcpRuntime.invalidate(owner, id)
          if (enabled && !signal.aborted) return mcpRuntime.load(owner, id)
        },
        ...(mcpUpdateConfirmation ? { update: {
          crypto: mcpCrypto,
          maxTools: () => readMcpSettings().max_tools_per_server,
          validateEndpoint: validateMcpToolEndpoint,
          confirmation: mcpUpdateConfirmation,
          ...(trustedIntents ? { credential: { id: randomUUID, stage: trustedIntents.stageMcpCredential } } : {}),
        } } : {}),
      }) : undefined, core.receipts && mcpCreateConfirmation && trustedIntents ? createMcpManagementCreateOperations(core, {
        settings: readMcpSettings, id: randomUUID, encrypt: mcpCrypto.encrypt,
        validateEndpoint: validateMcpToolEndpoint, authorize: authorizeRunWrite, confirmation: mcpCreateConfirmation,
        stageCredential: trustedIntents.stageMcpCredential,
      }) : undefined)
    }
    function confirmedOwnerTools(lease: AgentDispatchLease, authorize?: () => Promise<boolean>) {
      const confirmation = (action: string) => makeConfirmation(lease, action, authorize)
      const clientDeleteConfirmation = confirmation('delete_client')
      const projectDeleteConfirmation = projectDeleteJournal ? confirmation('delete_project') : undefined
      const scheduledTaskDeleteConfirmation = confirmation('delete_scheduled_task')
      const skillDeleteConfirmation = confirmation('delete_skill')
      const skillAuthorization = ownerAuthorization(lease, authorize)
      const knowledgeDeleteConfirmation = process.platform === 'linux' && core.receipts ? confirmation('delete_knowledge') : undefined
      const emailConfirmation = confirmation('send_email')
      const canvasDeleteConfirmation = confirmation('canvas_delete')
      const canvasDeleteNoteConfirmation = confirmation('canvas_delete_note')
      const canvasDisconnectConfirmation = confirmation('canvas_disconnect')
      const canvasBatchConfirmation = confirmation('canvas_batch')
      return {
        ...(trustedIntents ? createWebAgentCanvasWritePorts({
          core,
          resolveFileReference: resolveMindFile,
          batchConfirmation: canvasBatchConfirmation,
          deleteNoteConfirmation: canvasDeleteNoteConfirmation,
          disconnectConfirmation: canvasDisconnectConfirmation,
          deleteConfirmation: canvasDeleteConfirmation,
          publishBatchAndNotes: async event => {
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
          async publishDisconnect(event) {
            await publisher.publishResourceChanged({
              ownerId: event.ownerId, resource: 'mind', operation: event.operation,
              entityId: event.entityId, origin: event.origin, mutationId: event.mutationId,
              payload: { kind: 'relation', entity: event.entity },
            })
          },
          async publishDelete(event) {
            await publisher.publishResourceChanged({
              ownerId: event.ownerId, resource: 'mind', operation: event.operation,
              entityId: event.entityId, origin: event.origin,
              payload: { kind: 'canvas', entity: event.entity },
            })
          },
        }) : {}),
        ...(emailConfirmation ? {
          sendEmail: createWebAgentEmailTool({
            core, pool, confirmation: emailConfirmation, secretKey: config.secretKey, globalSmtp: config.smtp,
            showConfirmationAddresses: lease.input.source === 'web',
            mail: lease.input.source === 'web' ? createWebMailRuntime(env) : undefined,
            storageRoot: config.storageLocalPath, send: createSmtpTestDelivery(env), sanitizeHtml: sanitizeEmailHtml,
          }),
        } : {}),
        ...(clientDeleteConfirmation ? { clientDelete: createClientDeletePort(core, clientDeleteConfirmation) } : {}),
        ...(projectDeleteJournal && projectDeleteConfirmation ? {
          projectDelete: createProjectDeleteTool(core, {
            ...projectDeleteJournal, transactionPort: createBorrowedPostgresProjectTrashTransaction,
            storage: projectTrashStorage, publish: publishProjectMutation,
          }, projectDeleteConfirmation),
        } : {}),
        ...(scheduledTaskDeleteConfirmation ? {
          scheduledTaskDelete: createScheduledTaskDeleteTool(core, scheduledTaskDeleteConfirmation, async (ownerId, id) => {
            await publisher.publishResourceChanged({ ownerId, resource: 'scheduled_tasks', operation: 'delete', entityId: id, origin: null })
          }),
        } : {}),
        ...(skillDeleteConfirmation ? {
          skillDelete: createFileSkillDeleteTool(config.storageLocalPath, skillDeleteConfirmation,
            createDurableFileSkillDeletePort({ core, dataRoot: config.storageLocalPath, confirmation: skillDeleteConfirmation,
              authorize: skillAuthorization.authorizeRunWrite,
              automatic: () => sessionAutomaticMode(lease.identity),
              storage: createWebAgentSkillDeleteStorage({ dataRoot: config.storageLocalPath, async publish(ownerId) {
                await publisher.publishResourceChanged({ ownerId, resource: 'skills', operation: 'refresh' })
              } }),
            })),
        } : {}),
        ...(knowledgeDeleteConfirmation ? { knowledgeDelete: createKnowledgeDeleteTool(createLocalAgentKnowledgeDeletePort(
          core, config.storageLocalPath, knowledgeStore, knowledgeDeleteConfirmation,
        )) } : {}),
      }
    }
    const videoPorts = videoProcessorPorts()
    const audioProcessor = createImAudioProcessor()
    async function mountAgentMedia(identity: RunIdentity, interactiveWeb = false) {
      if (!bubblewrapRootfs) return null
      const snapshot = await (interactiveWeb ? readAgentShellSnapshot.interactiveWeb : readAgentShellSnapshot)(identity.ownerId, identity.sessionId)
      return snapshot?.facts.userEnabled
        ? shellMounts(identity.ownerId, snapshot.workspaceId, snapshot.facts.fullUserSandboxWrite, '.') : null
    }
    function mediaTool(lease: AgentDispatchLease, resolve: ProviderRuntimeOptions['resolve'], modelIdentity: string | null | undefined,
      authorize?: () => Promise<boolean>) {
      const transportFactory = createNodeProviderTransportFactory(modelNetwork(env))
      const authorizeOwner = async () => await dispatch.isCurrent(lease) && (!authorize || await authorize())
      const voice = createImVoiceSelection({ pool, document: () => readConfigOverride(overridePath), environment: env,
        authorize: ownerId => ownerId === lease.identity.ownerId ? authorizeOwner() : Promise.resolve(false),
      })
      const transcriber = createImVoiceTranscriber<ImVoiceInput>({
        ownerId: lease.identity.ownerId, voice, authorize: authorizeOwner, provider: { transportFactory },
        audio: audioProcessor, diagnose() {},
      })
      return createViewMediaTool({
        model: async (identity, signal) => modelIdentity ? (await resolve(identity, modelIdentity, signal)).config : null,
        async video(selected, run) {
          const transport = transportFactory.snapshot(selected).create()
          try { return await run({ ...videoPorts, transport, digest }) }
          finally { await transport.close() }
        },
        transcribe: (_identity, input, signal) => transcriber.transcribe(input, signal),
        async authorize(identity, signal) {
          signal.throwIfAborted()
          return identity.ownerId === lease.identity.ownerId && identity.sessionId === lease.identity.sessionId && identity.runId === lease.identity.runId
            && await authorizeOwner()
        },
        async supportsImage(identity, signal) {
          if (!modelIdentity) return false
          const { config } = await resolve(identity, modelIdentity, signal)
          return (config.capability_overrides?.image ?? config.image ?? adapterFor(config).capabilities(config).image) === true
        },
        mount: identity => mountAgentMedia(identity, lease.input.source === 'web'),
        ...(lease.input.source === 'web' || authorize ? { attachments: { pool, download: options.downloadAttachment } } : {}),
        open: publicWebEgress.open,
        report(error, identity) {
          try { agentLog.diagnose('view_media_failed', { identity, phase: 'read', error }) } catch { /* 诊断不得影响工具结果。 */ }
        },
      })
    }
    async function ownerFileTools(lease: AgentDispatchLease, binding: Pick<AgentRunBinding, 'resolve' | 'selection'>,
      allowsConfirmation: boolean, authorize?: () => Promise<boolean>) {
      const diagnose = (reason: string) => {
        try {
          agentLog.log.write({ identity: lease.identity, at: Date.now(), level: 'info',
            event: 'agent.tools.shell_unavailable', attributes: { shellAvailabilityReason: reason } })
        } catch { /* 诊断日志不可影响工具装配。 */ }
      }
      const authorizeFiles = async (identity: import('@gugu/core/agent').RunIdentity, signal: AbortSignal,
        report?: (reason: string) => void) => {
        signal.throwIfAborted()
        if (identity.ownerId !== lease.identity.ownerId || identity.sessionId !== lease.identity.sessionId
          || identity.runId !== lease.identity.runId) return false
        if (!await dispatch.isCurrent(lease)) { report?.('lease_inactive'); return false }
        if (authorize && !await authorize()) { report?.('im_unauthorized'); return false }
        signal.throwIfAborted()
        return true
      }
      const readShell = async (identity: import('@gugu/core/agent').RunIdentity, report?: typeof diagnose) => {
        const readScope = lease.input.source === 'web' ? readAgentShellSnapshot.interactiveWeb : readAgentShellSnapshot
        const snapshot = await readScope(identity.ownerId, identity.sessionId, report)
        if (snapshot && !snapshot.facts.userEnabled) report?.('user_disabled')
        return snapshot?.facts.userEnabled ? snapshot : null
      }
      const read = async (identity: import('@gugu/core/agent').RunIdentity, signal: AbortSignal) => {
        if (!await authorizeFiles(identity, signal, diagnose)) return null
        const snapshot = await readShell(identity)
        signal.throwIfAborted()
        return snapshot
      }
      const allowsShell = allowsConfirmation || lease.input.source === 'im'
        && imOwnerCanConfirm(lease.input.im, !!authorize, 'shell')
      const confirmation = allowsShell && bubblewrapRootfs ? makeConfirmation(lease, 'shell', authorize) : undefined
      if (!allowsShell) diagnose('confirmation_unavailable')
      else if (!bubblewrapRootfs) diagnose('sandbox_unavailable')
      else if (!confirmation) diagnose('confirmation_unavailable')
      const imAuthorized = !confirmation || !authorize || await authorize()
      if (!imAuthorized) diagnose('im_unauthorized')
      // 装配先于 Run 激活。执行仍须校验已激活的会话与当前 fencing lease。
      const shell = confirmation && bubblewrapRootfs && imAuthorized && await readShell(lease.identity, diagnose)
        ? { rootfs: bubblewrapRootfs, confirmation, log: runtimeLog,
          claim: (reference: Parameters<typeof confirmation.claim>[1], signal: AbortSignal) =>
            core.db.transaction().execute(tx => confirmation.claim(tx, reference, signal)) }
        : undefined
      const deleteItem = allowsConfirmation && makeConfirmation(lease, 'delete_item', authorize)
      const restoreItem = allowsConfirmation && makeConfirmation(lease, 'restore_item', authorize)
      const purgeFile = allowsConfirmation && makeConfirmation(lease, 'permanent_delete', authorize)
      return createOwnerFileTools({
        shell, read, mounts: shellMounts, viewMedia: mediaTool(lease, binding.resolve, binding.selection.modelIdentity, authorize),
        ...(process.platform === 'linux' && deleteItem && restoreItem && purgeFile ? { trash: {
          pool, storageRoot: config.storageLocalPath,
          automatic: () => sessionAutomaticMode(lease.identity),
          async authorize(identity, signal) {
            if (!await authorizeFiles(identity, signal, diagnose)) return false
            const result = await pool.query(`SELECT 1 FROM users WHERE id=$1
              AND is_active=TRUE AND COALESCE(account_status,'active')='active'`, [identity.ownerId])
            signal.throwIfAborted()
            return result.rowCount === 1
          },
          async currentDirectory(identity) {
            const { ownerId, sessionId } = identity
            const snapshot = await readAgentShellSnapshot(ownerId, sessionId)
            if (!snapshot) return null
            if (snapshot.workspaceId === null) return '/personal'
            const target = await readFileWorkspace(ownerId, Number(sessionId), { explicitOnly: true })
            if (!target) return null
            const directory = target.kind === 'directory' ? target.directoryId : { projectId: target.projectId }
            return sandboxTarget(await resolveFileDirectoryRoot(pool, ownerId, directory))
          },
          confirmations: { delete_item: deleteItem, restore_item: restoreItem, permanent_delete: purgeFile },
          claim: (gate, reference, signal) => core.db.transaction().execute(tx => gate.claim(tx, reference, signal)),
        } } : {}),
      })
    }
    /** Web 与 IM 主人共用业务工具装配，只有宿主身份、交互和投递端口随会话变化。 */
    async function ownerRunTools(lease: AgentDispatchLease, timezone: string, binding: Pick<AgentRunBinding, 'resolve' | 'selection'>,
      imAuthorize?: () => Promise<boolean>) {
      const web = lease.input.source === 'web'
      // 只有已核验的 IM 主人才会携带实时授权回调。
      const imOwner = lease.input.source === 'im' && imAuthorize ? lease.input.im : undefined
      const privateIm = imOwner?.chatType === 'c2c'
      const canConfirm = web || (privateIm && imOwner.platform !== 'wechat')
      const confirmation = (action: string) => canConfirm ? makeConfirmation(lease, action, imAuthorize) : undefined
      const { accessVersion, authorizeRunWrite } = ownerAuthorization(lease, imAuthorize)
      const calendarConfirmation = confirmation('delete_event')
      const mailConfirmation = confirmation('organize_mail')
      const unpinConfirmation = confirmation('unpin_message')
      const delivery = createPostgresSessionDelivery({
        pool, db: core.db, dispatchSecret: config.secretKey, dispatchTtlSeconds: 604800,
        pin: async identity => providerBinding.pin(identity, await sessionModelChoice(pool, identity)),
        diagnose(identity, phase, error) {
          agentLog.diagnose('session_send_failed', { identity, phase, error })
        },
        async notify(identity) {
          const sessionId = Number(identity.sessionId)
          const results = await Promise.allSettled([
            agentRunLifecycle?.service.wake(identity.ownerId, sessionId),
            publisher.publishResourceChanged({ ownerId: identity.ownerId, resource: 'sessions', operation: 'update', entityId: sessionId, origin: null }),
          ])
          for (const result of results) {
            if (result.status !== 'rejected') continue
            try { agentLog.diagnose('session_send_failed', { identity: lease.identity, phase: 'notify', error: result.reason }) }
            catch { /* 通知诊断不影响已提交的投递。 */ }
          }
        },
      })
      const sessions = createPostgresAgentSessionDirectoryReader(pool, createPostgresAgentExecutionPhaseReader(pool))
      let webDownload: ReturnType<typeof createWebAgentDiskDownloadTool> | undefined
      if ((web || imOwner) && process.platform === 'linux') {
        try {
          publicWebEgress.assertConfigured()
          webDownload = createWebAgentDiskDownloadTool({ pool, lease, storageRoot: config.storageLocalPath, open: publicWebEgress.open, authorizeImOwner: imAuthorize })
        } catch { /* 当前 Host 的公网出站能力不可用。 */ }
      }
      return {
        ...await ownerFileTools(lease, binding, canConfirm, imAuthorize),
        sessions: delivery ? { ...sessions, receipt: delivery.receipt } : sessions,
        sessionSend: delivery?.sessionSend,
        ...(canConfirm ? { ...confirmedOwnerTools(lease, imAuthorize), mcpManagement: ownerMcpManagement(lease, imAuthorize) } : {}),
        ...await commonTools(lease, timezone, calendarConfirmation && {
          ...calendarConfirmation, automatic: { enabled: () => sessionAutomaticMode(lease.identity), authorize: authorizeRunWrite },
        }, imAuthorize, {
          create_scheduled_task: confirmation('create_scheduled_task'),
          update_scheduled_task: confirmation('update_scheduled_task'),
        }, () => accessVersion(lease.identity)),
        ...(web || imOwner ? { imageGeneration: await imageTool(lease, imAuthorize) } : {}),
        ...(webDownload ? { webDownload } : {}),
        ...((web || privateIm) ? {
          sessionPins: createSessionPins(core.db, 'postgres'),
          ...(unpinConfirmation ? { unpinMessage: createUnpinMessageTool(core.db, 'postgres', unpinConfirmation) } : {}),
          ...(mailConfirmation ? { organizeMail: createOrganizeMailTool(core.db, mailConfirmation, async (identity, params, signal) => {
            if (identity.ownerId !== lease.identity.ownerId || !await core.db.transaction().execute(tx => authorizeRunWrite(tx, identity, signal)))
              throw new Error('当前会话无权整理邮箱')
            return createWebMailRuntime(env).organizeForAgent(lease.identity.ownerId, params, signal)
          }) } : {}),
          listMail: createListMailTool(async (query, identity, signal) => {
            if (!await core.db.transaction().execute(tx => authorizeRunWrite(tx, identity, signal)))
              throw new Error('当前会话无权读取邮箱')
            return createWebMailRuntime(env).listForAgent(lease.identity.ownerId, query, signal)
          }),
          projectWorkspaceBinding: createWebProjectWorkspaceBinding(core.db, authorizeRunWrite),
          recentAttachments: createWebAgentRecentAttachmentsPort(pool, lease, Date.now, imAuthorize),
          workspaceCreation: createWebAgentWorkspaceCreatePort({
            core,
            pool,
            lease,
            authorizeImOwner: imAuthorize,
            createDeclaration: (ownerId, input) => workspaceCreate(ownerId, input),
            createDirectory: (ownerId, name) => workspaceDirectories.create(ownerId, name),
            async readWorkspace(ownerId, workspaceId, signal) {
              const row = await agentWorkspaces.get(ownerId, workspaceId, signal)
              return row ? { ...row } : null
            },
            async listWorkspaces(ownerId, signal) {
              return (await agentWorkspaces.list(ownerId, signal)).map(row => ({ ...row }))
            },
          }),
          ...(core.receipts ? { undoLastAction: createUndoLastActionTool(
            createWebAgentUndoLastActionPort({ core, pool, lease, operations: agentUndoOperations, authorizeImOwner: imAuthorize }),
          ) } : {}),
        } : {}),
        ...((web || imOwner) && memoryEnabled && process.platform === 'linux' && core.receipts && canRebuildAgentMemoryIndex() ? {
          remember: createLocalAgentRememberPort({
            core, storageRoot: config.storageLocalPath, authorize: authorizeRunWrite,
            group: imOwner?.chatType === 'group' ? imOwner : undefined,
            onMemoryChanged: options.publishPersonalMemoryChanged,
            embedding: { resolve: resolveEmbeddingSettings, createTransport: createEmbeddingTransport },
          }),
        } : {}),
      }
    }
    imOwnerTools = async (lease, timezone, authorize, binding, verifiedOwner) => {
      if (lease.input.source !== 'im' || !verifiedOwner) return { tools: {} }
      const tools = await ownerRunTools(lease, timezone, binding, authorize)
      const canConfirm = lease.input.im.platform !== 'wechat'
      return {
        tools: { ...tools, subagentTools: createSubagentServiceTools(subagents) },
        historicalSaveAttachment: createSaveAttachmentTool(createWebAgentSaveAttachmentPort({
          core, pool, lease, storageRoot: config.storageLocalPath, downloadAttachment: options.downloadAttachment,
          authorizeOwner: authorize,
        })),
        shellState: async () => {
          if (!tools.shell || !await authorize()) return null
          return readAgentShellSnapshot.describe(lease.identity.ownerId, lease.identity.sessionId)
        },
        mcpConfirmation: canConfirm && lease.input.im.chatType === 'c2c' ? bindMcpConfirmation(lease, authorize) : undefined,
        describe: canConfirm ? interactionActivation.describe : undefined,
      }
    }
    const digest = (value: unknown) => createHash('sha256').update(stableJson(value)).digest('hex')
    const noUnisolatedExecution = {
      async authorize() { throw Object.assign(new Error('Web Agent 执行能力未启用'), { code: 'denied' }) },
      executor: { async execute() { throw new Error('Web Agent 执行能力未启用') } },
    }
    const replayImages = createWebHistoryImageReplayPort(pool, config.storageLocalPath)
    const baseContext = {
      digest,
      nextId: randomUUID,
      finalization: { async complete(input: { identity: RunIdentity }) { options.publishPersonalHistoryChanged?.(input.identity.ownerId) } },
      references: withHistoryImageReferences(withViewMediaReferences({
        async dehydrate(entry: import('@gugu/core/agent').MessageEntry) { return entry.message },
        async hydrate(entry: import('@gugu/core/agent').MessageEntry) { return entry.message },
      }), replayImages),
      preparation: {
        async buildRag() { return { tail: [] } },
        formatMessageTime: formatAgentHistoryMessageTime,
        replayImages,
      },
      compaction: { async summarize() { throw new Error('Web Agent 压缩服务未绑定') } },
      async prepareRequest() { throw new Error('Web Agent Provider 请求服务未绑定') },
      currentRequest() { return null },
      async stageContinuation() { throw new Error('Web Agent Provider 续接服务未绑定') },
      async releaseContinuations() {},
      diagnoseCompactionFailure(input: { identity: import('@gugu/core/agent').RunIdentity; revision: number; contextInput: number | null }) {
        agentLog.log.write({ identity: input.identity, at: Date.now(), level: 'warn', event: 'agent.context.compaction_failed',
          attributes: { reason: 'summary_failed', revision: input.revision, contextInput: input.contextInput } })
      },
    }
    const reflectionCommands = createRedisLeaseCommands(agentRedisUrl)
    const reflectionModelScope = createReflectionModelScope(config.secretKey)
    const legacyReflectionClaim = createRedisAgentReflectionInbox({ commands: reflectionCommands })
    const legacyReflectionEnqueue = createRedisAgentReflectionQueue({ commands: reflectionCommands, modelScope: reflectionModelScope })
    let reflectionIntervals: ReturnType<typeof createPostgresWebReflectionIntervals> | undefined
    if (memoryEnabled && process.platform === 'linux' && core.receipts) {
      const { rows: [schema] } = await pool.query<{ available: boolean; compaction: boolean }>(`
        SELECT to_regclass('web_reflection_intervals') IS NOT NULL AS available,
          EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('web_reflection_intervals')
            AND attname='compaction_through' AND NOT attisdropped) AS compaction`)
      if (schema?.available) reflectionIntervals = createPostgresWebReflectionIntervals({ pool, modelScope: reflectionModelScope, compactionEnabled: schema.compaction, secretKey: config.secretKey })
      const source = createPostgresOwnerReflectionSource(pool)
      ownerReflectionWork = createOwnerReflectionWork({
        async claim() { return await legacyReflectionClaim() ?? await reflectionIntervals?.claim() ?? null },
        writer: createLocalOwnerReflectionWriter({
          core, storageRoot: config.storageLocalPath, authorize: authorizeOwnerReflectionWrite,
          onMemoryChanged: options.publishPersonalMemoryChanged,
        }),
        checkSource: source,
        extract: createOwnerReflectionExtractor({
          pool, source, bind: providerBinding.bind, modelScope: reflectionModelScope,
          context: { ...baseContext, observation: loopScopeTrace?.forSource('reflection') },
          transport: model => createNodeProviderTransportFactory({ ...modelNetwork(env), allowLocal: !model.isByok }),
          readPrompt: async () => readAgentPrompt('reflection.md', promptRoot),
          timezone: serverTimezone,
          diagnose: () => writeTimestampedAgentDiagnostic('Web Agent 反思分支失败'),
        }),
        diagnose: () => writeTimestampedAgentDiagnostic('Web Agent 反思批次未完成'),
      })
    }
    const runtime = {
      clock: { now: () => new Date().toISOString() },
      interactions: { async activate() { throw new Error('Web Agent 交互能力未启用') } },
      sanitizeText: stripThinking,
      createStreamSanitizer: () => new ProviderStreamSanitizer(),
      presentError(error: unknown) {
        if (error instanceof ProviderError && error.code === 'authentication' && !error.options.upstreamCode)
          return { code: error.code, text: '模型服务拒绝了当前凭据，请检查所选模型的 API Key 和服务地址。' }
        if (error instanceof ProviderError) return { code: error.code, text: providerErrorMessage(error) }
        return error instanceof AgentRunError
          ? { code: error.code, text: '本轮运行未能完成，请稍后重试。' }
          : { code: 'internal_error', text: '生成失败，请稍后重试。' }
      },
      async presentToolResult(value: unknown) { return value },
      async publish() {},
      log: agentLog.log,
      observation: loopScopeTrace?.observation,
      diagnose: agentLog.diagnose,
    }
    const source = {
      pool,
      files: createLocalPreferenceTextFiles(config.storageLocalPath),
      memoryStorageRoot: config.storageLocalPath,
      redis: { get: (key: string) => redisValues(key) },
      serverTimezone,
      now: Date.now,
      external: {
        loadImChannels: createAgentImChannelLoader({ pool, redis: { get: (key: string) => redisValues(key) }, enabled: platform => imPlatforms().includes(platform) }),
        async loadImMemory() { throw new Error('Web Agent IM memory 必须绑定当前 Run') },
        loadKnowledge: createAgentKnowledgeOverviewLoader(knowledgeStore),
      },
      builder: {
        now: Date.now,
        staticPrompt(selection: import('@gugu/core/agent').ContextSourceSelection, _identity: import('@gugu/core/agent').RunIdentity, style: import('@gugu/core/agent').Json = {}, timezone?: string) {
          const prompts = readPrompts()
          return {
            ...prompts,
            chatFileWorkspace: selection.groupChat || !selection.contextPolicy.loadOwnerContext ? undefined
              : selection.workspaceBinding ? {
                name: String(selection.workspaceBinding.workspace_name), space: String(selection.workspaceBinding.space),
                projectId: typeof selection.workspaceBinding.project_id === 'number' ? selection.workspaceBinding.project_id : undefined,
              } : null,
            smartView: sceneAllowsPrompt(selection.scene ?? 'default', 'smart_view') ? readAgentPrompt('smart_view.md', promptRoot) : undefined, skillIndex,
            locale: selection.locale, groupChat: selection.groupChat, scene: selection.scene,
            ...agentPromptPreferenceFields(style),
            timezone: timezone || serverTimezone,
            now: new Date(),
          }
        },
        sessionInfo() { return {} },
        systemInMessages() { return false },
      },
    }
    const scheduledContext = createWebScheduledTaskContextSources({
      pool, storageRoot: config.storageLocalPath, redis: source.redis, serverTimezone,
      memoryVectorSearch: createAgentMemoryVectorSearchFactory({
        storageRoot: config.storageLocalPath,
        embedding: { resolve: resolveEmbeddingSettings, createTransport: createEmbeddingTransport },
      }),
      now: Date.now, imPlatformEnabled: platform => imPlatforms().includes(platform), staticPrompt: source.builder.staticPrompt,
    })
    const scheduledTools = createWebScheduledTaskToolResources({
      core, now: () => new Date(), timezone: identity => scheduledContext.data.loadTimezone(identity),
      filterConfigured: filterConfiguredWebAgentTools, ownerResources,
      email: core.receipts ? (automation, assertLease) => createWebAgentEmailTool({
        core, pool, automation, secretKey: config.secretKey, globalSmtp: config.smtp,
        storageRoot: config.storageLocalPath, sanitizeHtml: sanitizeEmailHtml,
        async send(delivery, signal) {
          await assertLease()
          await createSmtpTestDelivery(env)(delivery, signal)
        },
      }) : undefined,
      skillCatalog: { builtins: builtinSkillDefinitions, fingerprint: createSecurityEventFingerprint(config.secretKey), dataRoot: config.storageLocalPath },
      mcp: { directory: mcpSkillTools, runtime: mcpRuntime },
    })
    const scheduledShell = createWebScheduledShellBinding({
      core, readPolicy: readAgentShellSnapshot.readScheduledShellPolicy,
    })
    scheduledAttempt = createWebScheduledTaskAgentAttempt({
      bindProvider: providerBinding.bind, usagePool: pool,
      observation: loopScopeTrace?.forSource('scheduled'),
      async prepareHarness({ identity, task, model, prompt, assertLease, toolsForRun }) {
        if (!assertLease) throw new Error('定时任务租约未绑定')
        await assertLease()
        const { webSearch, httpGet } = await createWebAgentSearchPorts({
          identity, binding: { resolve: model.resolve, selection: {
            modelIdentity: model.modelIdentity, contextWindow: model.contextWindow, locale: 'zh-CN',
            groupChat: Boolean(task.groupScope), workspaceBinding: null,
            contextPolicy: { loadOwnerContext: !task.groupScope, memoryEnabled: memoryEnabled && !task.groupScope },
          } },
          readSafeEgress, egress: publicWebEgress, secretKey: config.secretKey, digest,
        })
        const { tools, preparation, readSkillIndex } = await scheduledTools({ identity, task, assertLease, shell: scheduledShell?.(task),
          additionalReadTools: [...(toolsForRun?.(identity) ?? []), ...(webSearch ? [webSearch] : []),
            ...(httpGet && !task.groupScope ? [createHttpGetTool(httpGet)] : [])],
          sendFile: scheduledTaskSupportsFileDelivery(task.channels)
            ? assertCurrent => options.scheduledAttachments.toolForRun(assertCurrent, task.channels.every(channel => ['im', 'feishu', 'qq', 'wechat', 'telegram'].includes(channel))) : undefined })
        return {
          context: { ...baseContext, async load(candidate, signal) {
            const builder = scheduledContext.createBuilder(await readSkillIndex(candidate, signal))
            return createScheduledTaskContextLoader({
              ...scheduledContext, builder, identity, task, model, prompt, memoryEnabled,
            })(candidate, signal)
          } },
          runPreparation: preparation, runtime: { ...runtime, tools }, executor: noUnisolatedExecution,
          provider: {
            transportFactory: createNodeProviderTransportFactory({
              ...modelNetwork(env), allowLocal: !model.usageConfig.isByok,
            }),
            diagnose() { writeTimestampedAgentDiagnostic('定时任务模型调用失败') },
          },
        }
      },
    })
    const agentUndoOperations = createHostCoreUndoOperations(pool, createRuntimeUndoTransactionPort(core), async (ownerId, event) => {
      await publisher.publishResourceChanged({
        ownerId, resource: String(event.resource), operation: String(event.operation),
        origin: String(event.origin), entityIds: event.entity_ids as Array<number | string>,
      })
    }, { trash: projectTrashStorage, renameDirectory: projectDirectoryRenamer }, createLocalFileUndoStorage(config.storageLocalPath), createLocalSkillUndoStorage(config.storageLocalPath))
    const writeTitle = createFirstTurnTitleWriter(core.db, 'postgres')
    async function sessionAutomaticMode(parent: RunIdentity) {
      if (!config.workspaceRuntimeSettings.automaticModeEnabled) return false
      const { rows: [row] } = await pool.query<{ automatic: boolean }>(`
        SELECT p.data_json::jsonb->'automatic_mode_enabled' = 'true'::jsonb AS automatic
        FROM agent_sessions s
        JOIN user_preferences p ON p.user_id=s.user_id
        WHERE s.user_id=$1 AND s.id=$2`, [parent.ownerId, parent.sessionId])
      return row?.automatic === true
    }
    async function imageTool(lease: AgentDispatchLease, imAuthorize?: () => Promise<boolean>) {
      const confirmation = lease.input.source === 'im' && !imOwnerCanConfirm(lease.input.im, !!imAuthorize, 'generate_image')
        ? undefined : makeConfirmation(lease, 'generate_image', imAuthorize)
      return bindWebImageGeneration({
        pool, core, lease, env, configurationPath: overridePath, storageRoot: config.storageLocalPath,
        verifiedImOwner: !!imAuthorize,
        authorizeConfiguration: () => imAuthorize ? imAuthorize() : dispatch.isCurrent(lease, { requireActiveRun: false }),
        authorize: () => imAuthorize ? imAuthorize() : dispatch.isCurrent(lease),
        automatic: () => sessionAutomaticMode(lease.identity),
        confirmation,
        async withTransport(signal, execute) {
          signal.throwIfAborted()
          const transport = createNodeProviderTransport(modelNetwork(env))
          try { return await execute(transport) }
          finally { await transport.close() }
        },
        mount: identity => mountAgentMedia(identity),
        download: (owner, id) => options.downloadAttachment(owner, id),
      })
    }
    function bindMcpConfirmation(lease: AgentDispatchLease, imAuthorize?: () => Promise<boolean>) {
      const confirmation = makeConfirmation(lease, 'call_mcp_tool', imAuthorize)
      if (!confirmation) return undefined
      return {
        gate: confirmation.gate,
        readPolicy: createMcpConfirmationPolicy(createMcpServerConfigLister(core.db),
          () => sessionAutomaticMode(lease.identity)),
        claim: (reference: Parameters<typeof confirmation.claim>[1], signal: AbortSignal) =>
          core.db.transaction().execute(tx => confirmation.claim(tx, reference, signal)),
      }
    }
    const resourceFactory = createWebAgentRagResources({
      mcpConfirmation: bindMcpConfirmation,
      async writeSessionTitle(lease, reply, complete) {
        const { identity, input } = lease
        if (await writeTitle({ identity, anchorMessageId: String(input.userMessageId), reply, locale: input.locale, complete }))
          await publisher.publishResourceChanged({ ownerId: identity.ownerId, resource: 'sessions', operation: 'update', entityId: Number(identity.sessionId), origin: null })
      },
      compactionPool: pool,
      delegateCompaction: options.delegatePersonalCompaction,
      observation: loopScopeTrace?.observation,
      source,
      rag: {
        sessionPins: createSessionPins(core.db, 'postgres'),
        core, pool, storageRoot: config.storageLocalPath,
        enabled: () => ragEnabled && canRebuildAgentMemoryIndex(),
        async toolPorts(lease, _binding, context) {
          const { authorizeRunWrite } = ownerAuthorization(lease)
          const fileSkills = lease.input.source === 'web' ? (await fileSkillDefinitions(lease.identity.ownerId)).definitions : []
          return {
            askUser: createWebAgentAskUserAuthorization({
              pool, lease,
              enabled: () => config.workspaceRuntimeSettings.fullUserSandboxAuthorizationEnabled,
            }),
            callTool: true,
            ...await createWebAgentSearchPorts({
              identity: lease.identity, binding: _binding,
              readSafeEgress, egress: publicWebEgress, secretKey: config.secretKey, digest,
              research: {
                pool, readConfig: () => readConfigOverride(overridePath), environment: env, timezone: serverTimezone,
                schemaApplied: searchUsageSchemaApplied,
                durable: { core, authorize: authorizeRunWrite },
                imageStorageRoot: config.storageLocalPath,
                keyForVersion: version => confirmationKeys[String(version)] ?? '',
              },
            }),
            ...await ownerRunTools(lease, await context.loadTimezone(lease.identity), _binding),
            sendFile: createPresentFileTool(createWebAgentFilePresentPort({ pool, ownerId: lease.identity.ownerId, lease,
              storageRoot: config.storageLocalPath }), 'send_item'),
            saveAttachment: createSaveAttachmentTool(createWebAgentSaveAttachmentPort({ pool, core, storageRoot: config.storageLocalPath, downloadAttachment: options.downloadAttachment, lease })),
            presentFile: createWebAgentFilePresentPort({ pool, ownerId: lease.identity.ownerId, lease,
              storageRoot: config.storageLocalPath }),
            time: { now: () => new Date(), timezone: (identity: import('@gugu/core/agent').RunIdentity) => context.loadTimezone(identity) },
            linkButtons: createWebLinkButtonDeliveryPort(async candidate => candidate.ownerId === lease.identity.ownerId
              && candidate.sessionId === lease.identity.sessionId && candidate.runId === lease.identity.runId),
            skills: await createAgentSkillRuntimePorts({
              ownerId: lease.identity.ownerId,
              builtins: builtinSkillDefinitions,
              fileSkills, isFileSkillEnabled,
              fingerprint: createSecurityEventFingerprint(config.secretKey),
            }),
          }
        },
        embedding: {
          resolve: (ownerId, signal) => resolveEmbeddingSettings(ownerId, signal),
          createTransport: createEmbeddingTransport,
        },
      },
      reflection: {
        enqueue: reflectionIntervals?.enqueue ?? legacyReflectionEnqueue,
        stageCompaction: reflectionIntervals?.stageCompaction,
        enabled: () => !!ownerReflectionWork && canRebuildAgentMemoryIndex(),
        diagnose: () => writeTimestampedAgentDiagnostic('Web Agent 反思队列不可用'),
      },
      remaining: {
        context: {
          ...baseContext,
          resolveSteeredAttachments: createWebSteeredAttachmentResolver({
            pool, storageRoot: config.storageLocalPath, extractDocumentText: extractOfficeText,
          }),
        },
        preparation: {
          capabilities: {
            workspaceSupported: false,
            async filterConfigured(names) { return names },
            async shellPolicy(identity) {
              const snapshot = identity.subject.kind === 'session'
                ? await readAgentShellSnapshot(identity.ownerId, identity.subject.id) : null
              return { allowed: snapshot?.facts.userEnabled === true, needsConfirmation: false }
            },
            async shellState(identity) {
              return identity.subject.kind === 'session' ? readAgentShellSnapshot.describe(identity.ownerId, identity.subject.id) : null
            },
            appendShellProtocol(system: string) { return system },
            async catalog(_names, identity, tools, signal, context) {
              signal?.throwIfAborted()
              const preferences = await pool.query('SELECT data_json FROM user_preferences WHERE user_id=$1', [identity.ownerId])
              signal?.throwIfAborted()
              const snapshot = context?.userSkillSnapshot ?? (_names.includes('use_skill') && identity.subject.kind === 'session'
                ? (await fileSkillDefinitions(identity.ownerId)).definitions.map(skill => ({ id: skill.id, name: skill.name,
                  description: skill.description, path: skill.path! })) : [])
              const brief = createAgentToolBrief(preferences.rows[0]?.data_json, tools ?? [], snapshot)
              const enabled = ['search_tools', 'call_tool'].every(name => _names.includes(name))
              return { ...brief, mcpReminder: enabled ? mcpServiceReminder(await mcpSkillTools.services(identity.ownerId)) : '' }
            },
          },
          formatPrefix({ original }: { original: import('@gugu/core/agent').PrepareContextInput }) { return original.fixedPrefix },
        },
        materialize: createWebCurrentMessageMaterializer(pool, {
          storageRoot: config.storageLocalPath,
          extractDocumentText: extractOfficeText,
        }),
        runtime,
        interactionActivation,
        executor: noUnisolatedExecution,
        provider: { continuationStore: providerContinuationStore, continuationTtlMs: 35 * 60_000, diagnose() { writeTimestampedAgentDiagnostic('Web Agent Provider 调用失败') } },
        mcp: createWebAgentMcpProductionPorts({ directory: mcpSkillTools, runtime: mcpRuntime, services: mcpSkillTools.services }),
      },
    })
    const dispatch = createPostgresAgentDispatch(pool, config.secretKey)
    const subagentNotifications = createRedisAgentCancellationCommands(agentRedisUrl)
    const childCancellation = createRedisAgentRunCancellationPort(subagentNotifications, createRedisLiveSubscription(agentRedisUrl))
    const notifySubagent = async () => {
      wakeImSubagentParent?.()
      await subagentNotifications.publish(agentDispatchReadyChannel, '1')
    }
    const childStore = createPostgresAgentRunStore<CanonicalRunContext>(pool, config.secretKey, {
      async writeHistory() { throw new Error('子运行用量需在当前绑定的事务中写入') },
    })
    const deliveries = createSubagentDeliveryStore(core.db, config.secretKey, undefined, 'postgres', (tx, identity) => registerWebSubagentStartup(tx, identity, config.secretKey))
    const inbox = createAgentInbox(core.db, config.secretKey, { onMessageCommitted: notifySubagent })
    async function readSubagentParent(identity: RunIdentity, includeCancelled = false) {
      const { rows: [row] } = await pool.query<{ nonce: Buffer; payload: Buffer; source: string }>(`SELECT d.nonce,d.payload,s.source FROM agent_run_dispatch d
        JOIN agent_sessions s ON s.id=d.session_id AND s.user_id=d.user_id
        WHERE d.user_id=$1 AND d.session_id=$2 AND d.run_id=$3 AND ($4 OR NOT d.cancel_requested)`,
      [identity.ownerId, identity.sessionId, identity.runId, includeCancelled])
      if (!row) return null
      const input = decryptAgentDispatchInput(config.secretKey, identity, row.nonce, row.payload)
      if (input.source === 'im' ? input.im.chatType !== 'c2c' || !bindImSubagentParent : row.source !== 'web') return null
      const context = (await childStore.read(identity))?.context
      return context ? { context, input } : null
    }
    const searcherWorkspace = async (parent: RunIdentity) => digest(await readFileWorkspace(parent.ownerId, Number(parent.sessionId)))
    const searcherFiles = createWebSearcherFileAccess(pool, config.storageLocalPath)
    const subagents = createSubagentService({
      deliveries, childCheckpoints: childStore, inbox, schedule: notifySubagent,
      async requestCancellation(identity) {
        await dispatch.requestCancel(identity.ownerId, identity.sessionId, identity.runId)
        await childCancellation.request(identity)
        await childCancellation.notify(identity)
        await notifySubagent()
      },
      async parentBinding(identity) {
        const parent = await readSubagentParent(identity)
        return parent ? { agentId: 'builtin:main', modelIdentity: parent.context.modelIdentity, workspaceFingerprint: await searcherWorkspace(identity) } : null
      },
      authorizeResources: searcherFiles.authorize,
    })
    readSubagentSnapshot = (ownerId, sessionId, runId, childId) =>
      subagents.snapshot({ ownerId, sessionId: String(sessionId), runId }, childId)
    async function reconstructChild(lease: AgentDispatchLease) {
      const { identity } = lease
      const { rows: [origin] } = await pool.query<{ parent_session_id: string; parent_run_id: string }>(`
        SELECT d.parent_session_id,d.parent_run_id FROM agent_subagent_deliveries d
        JOIN agent_subagent_executions e USING(child_run_id)
        WHERE d.owner_id=$1 AND e.child_session_id=$2 AND e.child_run_id=$3`,
      [identity.ownerId, identity.sessionId, identity.runId])
      if (!origin) return null
      const parent = { ownerId: identity.ownerId, sessionId: origin.parent_session_id, runId: origin.parent_run_id }
      const saved = await deliveries.readLaunch(parent, identity.runId, true)
      const parentRun = await readSubagentParent(parent, true)
      if (!saved || !parentRun || parentRun.context.modelIdentity !== saved.modelIdentity) return null
      const { input: parentInput, context: parentContext } = parentRun
      const launch = { ...saved, parent, identity }
      const { modelIdentity } = launch
      const signal = AbortSignal.timeout(20_000)
      const workspaceCurrent = async () => launch.workspaceFingerprint === undefined || launch.workspaceFingerprint === await searcherWorkspace(parent)
      if (!await workspaceCurrent()) throw new Error('父工作区绑定已变化')
      const recovery = { identity: parent, modelIdentity, accessScopeHash: parentContext.accessScopeHash }
      const imBinding = parentInput.source === 'im'
        ? await bindImSubagentParent?.(parent, parentInput, recovery, signal) : undefined
      if (parentInput.source === 'im' && !imBinding) throw new Error('私聊子运行授权已失效')
      const binding = imBinding ? { ...imBinding, contextWindow: imBinding.selection.contextWindow }
        : await providerBinding.bind(parent, signal, recovery)
      try {
        const selected = await binding.resolve(parent, modelIdentity, signal)
        const matches = (candidate: RunIdentity) => candidate.ownerId === identity.ownerId
          && candidate.sessionId === identity.sessionId && candidate.runId === identity.runId
        const accessScopeHash = digest([identity, selected.accessScopeHash, ...(launch.workspaceFingerprint === undefined ? [] : [launch.workspaceFingerprint])])
        const resolve = async (candidate: RunIdentity) => {
          if (!matches(candidate) || imBinding && !await imBinding.authorize()) throw new Error('子运行身份不匹配')
          return { ...selected, accessScopeHash, systemPrompt: '' }
        }
        const search = await createWebAgentSearchPorts({
          identity, binding: { resolve, selection: {
            modelIdentity, contextWindow: binding.contextWindow, locale: 'zh-CN', groupChat: false,
            workspaceBinding: null, contextPolicy: { loadOwnerContext: false, memoryEnabled: false },
          } },
          readSafeEgress, egress: publicWebEgress, secretKey: config.secretKey, digest,
        })
        const shellAuthorization = createWebDelegatedConfirmationAuthorization(core.db, parent, identity, accessScopeHash)
        const confirmation = trustedIntents && bubblewrapRootfs && launch.workspaceFingerprint
          && !launch.input.resourceRefs?.length ? createWebAgentToolConfirmation({
            pool, intents: trustedIntents, delegated: { identity, accessVersion: accessScopeHash }, action: 'shell',
            ...shellAuthorization,
            async describe(_candidate, snapshot) {
              if (!snapshot.displaySummary) throw new Error('操作确认摘要不可用')
              return { summary: snapshot.displaySummary }
            },
          }) : undefined
        const [referenceSearch, referenceShell] = searcherFiles.tools(parent, identity, launch.input.resourceRefs ?? [],
          async signal => Boolean(await shellAuthorization.authorize(identity, signal)) && await workspaceCurrent()
            && await readAgentShellSnapshot.allowsReferenceRead(parent.ownerId))
        const shell = confirmation && bubblewrapRootfs ? createWebAgentShell({
          rootfs: bubblewrapRootfs, confirmation, log: runtimeLog,
          async read(candidate, signal) {
            if (!await shellAuthorization.authorize(candidate, signal)) return null
            const snapshot = await readAgentShellSnapshot(parent.ownerId, parent.sessionId)
            return snapshot && digest(JSON.parse(snapshot.workspaceTarget)) === launch.workspaceFingerprint
              ? { ...snapshot, systemEnabled: false, isolatedWorkspace: undefined } : null
          },
          mounts: shellMounts,
          claim: (reference, signal) => core.db.transaction().execute(tx => confirmation.claim(tx, reference, signal)),
        }) : createAgentShellTool(async () => ({
          kind: "completed", successful: false, executed: false, mutated: false,
          value: { error: "当前子任务没有可用的 Shell 执行范围" },
        }), "按父会话权限执行 Shell。", false)
        const tools = createToolRegistry({
          tools: [...createSubagentServiceTools(subagents, 'child'), ...(referenceSearch ? [referenceSearch] : []), ...(search.httpGet ? [createHttpGetTool(search.httpGet)] : []),
            ...(search.webSearch ? [search.webSearch] : [])],
          confirmationGatedDestructiveTools: [referenceShell ?? shell],
          authorize: async (candidate, name) => matches(candidate) && filterConfiguredWebAgentTools([name]).length === 1
            && Boolean(await readSubagentParent(parent)) && (!imBinding || await imBinding.authorize()) && await workspaceCurrent(),
        })
        const store = createPostgresAgentRunStore<CanonicalRunContext>(pool, config.secretKey, {
          trackSubagentExecution: true,
          onSubagentDeliveryCommitted: notifySubagent,
          async writeHistory(client, candidate, _history, checkpoint) {
            await recordAgentUsage(client, candidate, checkpoint.totalUsage, binding.usageConfig, [], [])
          },
        })
        const connected = connectProviderHarness({
          ...baseContext,
          async load(candidate) {
            if (!matches(candidate)) throw new Error('子运行身份不匹配')
            const available = await tools.capabilities(candidate)
            return { input: { ...candidate, fixedPrefix: [], history: [] }, modelIdentity, accessScopeHash,
              contextWindow: binding.contextWindow, capabilities: { tools: available, toolNames: available.map(tool => tool.name) } }
          },
          async prepareRequest() { return { prefix: [], dynamicTail: [] } },
        }, { resolve, continuationStore: providerContinuationStore, continuationTtlMs: 35 * 60_000, transportFactory: createNodeProviderTransportFactory({
          ...modelNetwork(env), allowLocal: !binding.usageConfig.isByok,
        }) })
        const cancellation = {
          ...childCancellation,
          async isRequested(candidate: RunIdentity) {
            return await isWebSubagentParentCancelled(pool, parent) || await childCancellation.isRequested(candidate)
          },
        }
        const harness = createDelegatedAgentHarness(searcherPreset, launch, {
          context: connected.context, executor: noUnisolatedExecution,
          runtime: { ...runtime, tools: tools.tools, provider: connected.provider, store,
            interactions: createPostgresInteractionActivator(pool, interactionActivation),
            async publish(event) {
              if (event.type === 'interaction_required' || event.type === 'interaction_resolved')
                await publisher.publishAgentRunChanged({ ownerId: parent.ownerId, sessionId: Number(parent.sessionId),
                  runId: parent.runId, status: 'waiting' })
            },
            leases: createPostgresAgentRunLeasePort(pool, { dispatchLease: candidate => matches(candidate) ? lease : null }),
            cancellation,
          },
        })
        return { harness, cancellation, async close() {
          try { await connected.provider.close() }
          finally { binding.release() }
        } }
      } catch (error) { binding.release(); throw error }
    }
    const reconstruct = createWebAgentReconstructor({
      async publishBackgroundRun(identity, status) {
        await publisher.publishAgentRunChanged({ ownerId: identity.ownerId, sessionId: Number(identity.sessionId), runId: identity.runId, status })
      },
      authorizeReasoning: lease => dispatch.isCurrent(lease),
      subagentTools: lease => createToolRegistry({
        tools: createSubagentServiceTools(subagents, 'parent', true),
        authorize: async (candidate) => candidate.ownerId === lease.identity.ownerId
          && candidate.sessionId === lease.identity.sessionId && candidate.runId === lease.identity.runId
          && lease.input.source === 'web' && dispatch.isCurrent(lease),
      }),
      async readWorkspaceInstructions(lease, signal) {
        if (lease.input.source !== 'web') return undefined
        signal?.throwIfAborted()
        const { ownerId, sessionId } = lease.identity
        const target = await readFileWorkspace(ownerId, Number(sessionId), { explicitOnly: true })
        if (!target) return undefined
        const instructions = await shellMounts.readAgentInstructions(ownerId, target.workspaceId)
        signal?.throwIfAborted()
        return instructions
      },
      pool, secretKey: config.secretKey,
      observation: loopScopeTrace?.observation,
      redis: createRedisAgentCancellationCommands(agentRedisUrl),
      subscribe: createRedisLiveSubscription(agentRedisUrl),
      history: { async writeHistory() { throw new Error('只读 Agent event store 不接受历史写入') } },
      readReconstructionStatus: dispatch.readReconstructionStatus,
      async bind(lease, checkpoint) {
        const model = lease.input.source === 'web' ? lease.input.model : undefined
        if (checkpoint && model && (checkpoint.modelIdentity !== model.modelIdentity || checkpoint.accessScopeHash !== model.accessScopeHash))
          throw new Error('运行模型与恢复记录不匹配')
        const recovery = checkpoint ? {
          identity: checkpoint.identity, modelIdentity: checkpoint.modelIdentity, accessScopeHash: checkpoint.accessScopeHash,
        } : model && { identity: lease.identity, ...model }
        return providerBinding.bindRun(lease.identity, lease.input.locale, recovery)
      },
      async resources(lease, binding) {
        const labels = readStateLabelOverrides()
        const resources = await resourceFactory(lease, binding)
        return { ...resources,
          runtime: { ...resources.runtime, toolLabelOverride: createAgentToolLabelPicker(() => labels) },
          provider: {
            ...resources.provider,
            transportFactory: createNodeProviderTransportFactory({
              ...modelNetwork(env), allowLocal: !binding.usageConfig.isByok,
            }),
          },
        }
      },
    })
    const interactionProjection = createPostgresInteractionProjection(pool, config.secretKey)
    agentRunLifecycle = createWebAgentRunLifecycle({
      pool, db: core.db, subagents, secretKey: config.secretKey, storageRoot: config.storageLocalPath, redisUrl: agentRedisUrl, dispatchTtlSeconds: 7 * 24 * 60 * 60,
      observation: loopScopeTrace?.observation, runAgent: options.runAgent,
      accessVersion: providerBinding.accessVersion,
      pin: providerBinding.pin,
      reconstruct, reconstructChild,
      project: event => projectAgentRunEvent(event, { interaction: event => interactionProjection.interaction(event) }),
      diagnose: code => writeTimestampedAgentDiagnostic('Web Agent 运行生命周期失败', code),
    })
    const interactionRunStore = createPostgresAgentRunStore<import('@gugu/core/agent').CanonicalRunContext>(pool, config.secretKey, {
      async writeHistory() { throw new Error('只读交互恢复 store 不接受历史写入') },
    })
    const enqueueInteractionResume = createInteractionResumeEnqueuer(interactionRunStore, true)
    agentInteractionRespond = createAgentInteractionRespondService({
      pool, routeDelegated: true,
      effects: {
        ...createPostgresAgentInteractionCommandEffects({
          filesystemAuthorizationEnabled: () => config.workspaceRuntimeSettings.fullUserSandboxAuthorizationEnabled,
          secretKey: config.secretKey,
        }),
        redeemConfirmation: (_client, ownerId, code) => filesystemAuthorizationConfirmations.redeem(ownerId, code),
      },
      enqueue: enqueueInteractionResume,
      wake: (ownerId, sessionId) => agentRunLifecycle!.service.wake(ownerId, sessionId),
      diagnose: () => writeTimestampedAgentDiagnostic('Web Agent 交互恢复唤醒失败'),
    })
    const consumeSecret = createPostgresSecretInteraction(pool, {
      async encrypt(values) {
        const envelope = await createConfiguredByokEnvelope(env).encrypt(JSON.stringify(values), false)
        return { ciphertext: envelope.ciphertext, nonce: envelope.nonce, encryptedDataKey: envelope.encryptedDataKey, keyVersion: envelope.keyVersion }
      },
      enqueue: enqueueInteractionResume,
      async invalidate(client, ownerId) {
        await client.query('DELETE FROM user_mcp_tool_schema_snapshots WHERE user_id=$1', [ownerId])
      },
    })
    agentSecretInteraction = createAgentSecretInteractionService({
      consume: consumeSecret,
      async wake(ownerId, promptId, result) {
        const row = (await pool.query<{ session_id: number; schema_json: unknown }>(
          'SELECT session_id,schema_json FROM interaction_prompts WHERE id=$1 AND user_id=$2', [promptId, ownerId],
        )).rows[0]
        if (!row) return
        if (result.status !== 'cancelled') {
          const schema = objectSetting(row.schema_json), context = objectSetting(schema.context), target = objectSetting(context.secret_target)
          if (typeof target.server_id === 'string') await mcpRuntime.invalidate(ownerId, target.server_id)
        }
        await agentRunLifecycle!.service.wake(ownerId, Number(row.session_id))
      },
      diagnose: () => writeTimestampedAgentDiagnostic('Web Agent 凭据交互恢复唤醒失败'),
    })
  }
  return { scheduledAttempt, agentRunLifecycle, readSubagentSnapshot, ownerReflectionWork, agentInteractionRespond, agentSecretInteraction,
    agentRunLog: agentLog.log, imOwnerTools, registerImSubagentParentBinder }
}
