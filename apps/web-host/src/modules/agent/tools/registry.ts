import { createOwnerToolRegistry, type OwnerToolOptions } from '@gugu/core/tools/owner'
import type { PoolClient } from 'pg'
import type { AgentPromptDescriptionPorts, AgentRunBinding } from '@gugu/core/agent'
import type { AgentDispatchLease } from '../run/dispatch.js'

export type AgentToolRegistryOptions = OwnerToolOptions
export { createOwnerToolRegistry as createAgentToolRegistry }

export type SharedOwnerToolOptions = Pick<AgentToolRegistryOptions,
  'projects' | 'projectMutations' | 'search' | 'workspaces' | 'workspaceMutations'
  | 'viewMedia' | 'fileOverview' | 'canvases' | 'canvasPlaceableSearch' | 'canvasCreation'
  | 'canvasEdits' | 'canvasPlacements' | 'canvasRelations' | 'notes' | 'noteWrites' | 'noteLifecycle'
  | 'scheduledTasks' | 'scheduledTaskWrites' | 'calendar' | 'events' | 'calendarCreate' | 'calendarUpdate' | 'calendarDelete'
  | 'knowledge' | 'knowledgeWrites' | 'skillMetadata' | 'skillManagement' | 'publishClientsChanged'>

export type ImOwnerToolFactory = (lease: AgentDispatchLease, timezone: string, authorize: () => Promise<boolean>, binding: Pick<AgentRunBinding, 'selection' | 'resolve'>, verifiedOwner?: boolean) => Promise<{
  tools: Omit<AgentToolRegistryOptions, 'core' | 'authorize'>
  mcpConfirmation?: import('./mcp/ports.js').AgentMcpToolPortsOptions['confirmation']
  shellState?: () => Promise<string | null>
  historicalSaveAttachment?: AgentToolRegistryOptions['saveAttachment']
  describe?: AgentPromptDescriptionPorts<PoolClient>['describe']
}>
