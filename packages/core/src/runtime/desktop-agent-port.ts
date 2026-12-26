import type { RagQueryEmbeddingSettings } from '../agent/rag/query-embedding.js'
import type { DesktopGroupSender } from '../agent/run/sqlite-admission.js'
import type { AgentObservationPort } from '../agent/observation.js'
import type { DesktopAgentChatReference } from '../contracts/desktop.js'
import type { ProviderConfig } from '@gugu/model-gateway/providers/contracts'
import type { SqlDataRuntime } from '../data/runtime.js'
import type { DesktopMemoryFiles } from '../agent/memory/desktop-files.js'
import type { CoreError } from '../contracts/error.js'

import type { ScheduledTaskExecutionPlan } from '../tasks/run-now-read.js'

/** 平台 Agent 装配口；Core Worker 只依赖行为契约，不导入 Desktop 实现。 */
export interface DesktopAgentRuntimePort {
  runScheduledInstruction(task: ScheduledTaskExecutionPlan, isTrial: boolean, assertLease: () => Promise<void>):
    Promise<{ text: string; status: 'success' | 'failed' }>
  listBuiltinTools(): Promise<Array<{ name: string; description: string; enabled: boolean }>>
  backgroundTask?(sessionId: number, query: unknown): Promise<unknown>
  subagentSnapshot(sessionId: number, runId: string, childId: string): Promise<unknown>
  reconcileInterruptedRuns(): Promise<void>
  resumeReflections(): void
  invalidateEmbedding(): void
  memoryHistory?(fields: Record<string, unknown>): Promise<unknown>
  start(sessionId: number, text: string, clientId: string, config: ProviderConfig,
    embedding?: RagQueryEmbeddingSettings, interactive?: boolean, modelId?: string,
    attachments?: string[], references?: DesktopAgentChatReference[], queueClaim?: { key: number; token: string },
    locale?: string, groupSender?: DesktopGroupSender, resumePassiveMessage?: boolean, quotedText?: string): Promise<unknown>
  runModel(sessionId: number, runId: string): Promise<string | null | undefined>
  respond(sessionId: number, runId: string, promptId: number, eventId: string,
    reply: { token: string; selectedOptionIds?: string[]; customAnswer?: string } | { text: string } | { secrets: Record<string, string> | null } | null,
    config: ProviderConfig, embedding?: RagQueryEmbeddingSettings): Promise<unknown>
  notifyCancel(sessionId: number, runId: string): Promise<void>
  hasExecutingTasks?(): boolean
  close(): Promise<void>
}

export interface DesktopAgentRuntimeModule {
  DesktopAgentCoreError: typeof CoreError
  createDesktopAgentRuns(core: SqlDataRuntime, databasePath: string, ownerId: string,
    notify: (sessionId: number, runId: string) => void,
    hostRequest: (method: string, params: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>,
    memoryFiles?: DesktopMemoryFiles, observation?: AgentObservationPort,
    promptDirectory?: string): DesktopAgentRuntimePort
}
