
import type { ExecutionRequest,ExecutionResult } from '@gugu/sandbox/contracts'
import type { AgentObservationPort } from './observation.js'
import type { AgentRunLogPort } from './logging.js'
import type { CanonicalRunContext } from './models.js'
import type { Block,BranchInput,BranchName,CanonicalAreaSnapshot,CanonicalCompletionInput,CanonicalMessage,CanonicalSourceEffects,CapabilityCatalog,CompactionSummaryInput,ContextData,ContextSourceSelection,CurrentTurnSources,DispatchOutcome,DisplayItem,EarlyExit,FrozenProviderRequest,HistoryIdentity,InteractionResolution,Json,Lease,MessageEntry,NormalizedProviderRecovery,OpaqueProviderProjection,PendingInteraction,PersistedHistoryRow,PreparationIdentity,PrepareContextInput,PreparedContext,PreparedToolDefinition,ProviderEvent,ProviderRecoveryBoundary,ProviderRequest,RagContext,ReplyFacts,ReplyGateCall,RunCapabilities,RunCheckpoint,RunEvent,RunIdentity,SanitizerCheckpoint,SessionSnapshotState,SnapshotPayload,ToolCall,ToolPlan,ToolResult,Usage } from './models.js'

export interface ProviderProjectionPort<Wire> {
  project(input: {
    snapshot: CanonicalAreaSnapshot
    prefix: CanonicalMessage[]
    dynamicTail: CanonicalMessage[]
    modelIdentity: string
  }): OpaqueProviderProjection<Wire>
}

export interface ContextServices {
  /** Host 注入稳定 JSON 的不可逆指纹；不得以原文充当指纹。 */
  digest(value: unknown): string
  nextId(): string
}

/** 查询实现归 Data Adapter；读取必须属于同一个 owner/session 和稳定读取视图。 */
/** 按 owner 校验的附件读取端口；宿主负责真实字节与归属判定，Core 不碰存储路径。 */
export interface HistoryImageReplayPort {
  /** 读取一张历史图片字节；返回 null 表示附件不可用或归属不匹配。 */
  readImage(input: {
    ownerId: string
    sessionId: string
    runId?: string
    attachId: string
    expectedBytes?: number
  }, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mime: string } | null>
  /** 可选：单张图片字节上限。 */
  readonly maxInputBytes?: number
}

export interface HistoryReaderPort {
  read(input: HistoryIdentity, signal?: AbortSignal): Promise<{
    baselineSeq: number
    baselineIdentity?: import('./models.js').HistoryBaselineIdentity
    rows: PersistedHistoryRow[]
  }>
  /** 只返回已通过 owner 授权的内容块，不能把真实路径或签名 URL 落入 Canonical。 */
  hydrateReferences?(input: HistoryIdentity, rows: readonly PersistedHistoryRow[], signal?: AbortSignal): Promise<PersistedHistoryRow[]>
  /** 可选：请求投影阶段的历史图片回放端口。 */
  readonly replay?: HistoryImageReplayPort
}

export interface ContextReferenceCodec {
  /** 必须用可信owner恢复/验证稳定引用；缺失附件不能以空正文伪装成功。 */
  dehydrate(entry: MessageEntry, identity: HistoryIdentity, signal?: AbortSignal): Promise<CanonicalMessage>
  /** 按输入顺序校验整份检查点的引用。 */
  dehydrateBatch?(entries: readonly MessageEntry[], identity: HistoryIdentity, signal?: AbortSignal,
    timing?: (stage: string, durationMs: number) => void): Promise<readonly CanonicalMessage[]>
  hydrate(entry: MessageEntry, identity: HistoryIdentity, signal?: AbortSignal): Promise<CanonicalMessage>
}

export interface PreparationPorts extends ContextServices {
  buildRag(input: HistoryIdentity & {
    query: string
    history: readonly PersistedHistoryRow[]
    beforeMessageId: string | null
    snapshotText: string
  }, signal?: AbortSignal): Promise<RagContext>
  formatMessageTime?: (timestamp: string | number, timezone: string) => string
  /** 可选：请求组装阶段按 attach_id 回放历史图片（仅在当前轮之后分配剩余 20 张预算）。 */
  replayImages?: HistoryImageReplayPort
  /** 可选：当前请求允许的图片总数上限（默认 20）。 */
  maxImagesPerRequest?: number
}

export interface CanonicalContextPorts extends ContextServices {
  resolveSteeredReferences?(identity: RunIdentity, text: string, references: readonly unknown[]): Promise<Json>
  resolveSteeredAttachments?(identity: RunIdentity, text: string, ids: readonly string[], signal?: AbortSignal): Promise<{ text: string; blocks?: Block[] }>
  /** Optional LoopScope-only observations; never participates in context preparation or authorization. */
  readonly observation?: AgentObservationPort
  /** 独立子 Run 只保留最新压缩候选，旧版本消息由自身 checkpoint 替换。 */
  readonly compactionHistory?: 'latest'
  persistCompaction?(context: CanonicalRunContext): Promise<void>
  readonly finalization: CanonicalFinalizationPort
  writeSessionTitle?(input: CanonicalCompletionInput, complete: (prompt: string) => Promise<string>): Promise<void>
  readonly references: ContextReferenceCodec
  load(identity: RunIdentity, signal: AbortSignal): Promise<{
    input: PrepareContextInput
    modelIdentity: string
    contextWindow: number
    sourceEffects?: CanonicalSourceEffects
    accessScopeHash?: string
    replyContext?: {
      locale?: string
    }
    capabilities?: RunCapabilities
  } | EarlyExit>
  readonly preparation: Omit<PreparationPorts, keyof ContextServices>
  prepareRequest(identity: RunIdentity, signal?: AbortSignal, context?: CanonicalRunContext): Promise<{
    prefix: CanonicalMessage[]
    dynamicTail: CanonicalMessage[]
  }>
  /** 将本轮实际生成的请求前缀交给同一进程的 Provider。独立恢复仍由 prepareRequest 授权重建。 */
  rememberPreparedRequest?(identity: RunIdentity, request: Awaited<ReturnType<CanonicalContextPorts['prepareRequest']>>): void
  /** 压缩模型调用由独立 Provider adapter 提供，Harness 负责候选/边界/应用顺序。 */
  readonly compaction: CompactionPort<unknown>
  /** 从进程内快照取精确匹配的已追加主轮输出投影；缺失只能显式重建。 */
  currentRequest(identity: RunIdentity, input: {
    checkpointDigest: string
    modelIdentity: string
    accessScopeHash: string
    materialized: PreparedContext
  }): FrozenProviderRequest | null
  /** 只暂存不透明续接材料并返回非敏感记录ID；最终是否加密持久化按Reasoning策略与history事务共同决定，不能提前写库/发布。 */
  stageContinuation(input: {
    identity: RunIdentity
    round: number
    modelIdentity: string
    accessScopeHash: string
    areaDigest: string
    value: unknown
  }): Promise<string>
  /** 初始Canonical已建立后加载成功Run的私有续接；返回值仅为非敏感引用。 */
  initializeContinuation?(context: CanonicalRunContext, signal: AbortSignal, areaDigest: string): Promise<string | null>
  /** 释放本Run未提交的进程内私有材料；已由history事务接收的加密记录不在此删除。 */
  releaseContinuations(identity: RunIdentity): Promise<void>
  /** 受限诊断端口；原始摘要失败不得进入checkpoint、公开事件或日志。 */
  diagnoseCompactionFailure(input: {
    identity: RunIdentity
    revision: number
    contextInput: number | null
  }, error: unknown): void
}

export interface ContextDataPorts {
  loadTimezone(identity: HistoryIdentity, signal?: AbortSignal): Promise<string>
  loadProjects(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  loadEvents(identity: HistoryIdentity, timezone: string, signal?: AbortSignal): Promise<Json>
  loadNotes(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  loadFilesOverview(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  loadStylePreferences(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  loadImChannels(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  /** 下列端口不得复用上方串行数据库session。 */
  loadMemory(identity: HistoryIdentity, signal?: AbortSignal, query?: string): Promise<Json>
  loadImMemory(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
  loadKnowledge(identity: HistoryIdentity, signal?: AbortSignal): Promise<Json>
}

export interface ContextSourcePorts extends ContextServices {
  now(): number
  /** 与historyReader共享一致读取视图；不存在/不归属不能返回另一用户的空白替代品。 */
  readSnapshot(identity: RunIdentity, signal?: AbortSignal): Promise<SessionSnapshotState | null>
  readonly historyReader: HistoryReaderPort
  readonly data: ContextDataPorts
  currentRevision(identity: RunIdentity, signal?: AbortSignal): Promise<number>
  /** BYOK/Provider选择由独立模块负责；这里只接收不含凭据的稳定模型身份和预算。 */
  select(identity: RunIdentity, signal?: AbortSignal): Promise<ContextSourceSelection>
  /** 附件claim/授权不在来源loader复制；适配器返回所属当前用户的Canonical输入。 */
  currentTurn(identity: RunIdentity, signal?: AbortSignal): Promise<CurrentTurnSources>
  readonly builder: {
    /** 纯格式化边界，各数据域提供自己的可读概览；不得在此另开数据库或扩大读取权限。 */
    buildSnapshot(data: ContextData, selection: ContextSourceSelection, identity: RunIdentity): SnapshotPayload
    /** 每Run重算静态system；冻结snapshot正文仍由上一个步骤维护。 */
    buildRequest(snapshot: Pick<SnapshotPayload, 'snapshotContext' | 'userTimezone'> & { sessionInfo: Json }, selection: ContextSourceSelection, identity: RunIdentity): {
      systemPrompt: string
      systemInMessages: boolean
      fixedPrefix: CanonicalMessage[]
      latestToolSchemas?: readonly Block[]
    }
  }
}

export interface SessionSnapshotPorts extends ContextServices {
  now(): number
  currentRevision(identity: HistoryIdentity, signal?: AbortSignal): Promise<number>
  loadContext(identity: HistoryIdentity, signal?: AbortSignal): Promise<SnapshotPayload>
}

export interface CapabilityPreparationPorts {
  readonly workspaceSupported: boolean
  filterConfigured(names: readonly string[], identity: PreparationIdentity, signal?: AbortSignal): Promise<readonly string[]>
  shellPolicy(identity: PreparationIdentity, signal?: AbortSignal): Promise<{
    readonly allowed: boolean
    readonly needsConfirmation: boolean
  }>
  /** 唯一允许注入的实时权限说明：现有系统范围 Shell 环境说明。 */
  shellState(identity: PreparationIdentity, signal?: AbortSignal): Promise<string | null>
  appendShellProtocol(system: string): string
  /** 只返回目录元数据，不允许把工具权限范围写进提示词。 */
  catalog(names: readonly string[], identity: PreparationIdentity, tools?: readonly PreparedToolDefinition[], signal?: AbortSignal, context?: {
    readonly query: string
    readonly userSkillSnapshot?: readonly Json[]
  }): Promise<CapabilityCatalog | null>
}

export interface CanonicalRunPreparationPorts {
  /** 读取本轮可信入口配置，不从用户正文或Provider声明推导权限主体。 */
  configuration(identity: RunIdentity, signal: AbortSignal): Promise<{
    identity: PreparationIdentity
    source: string
    toolNames: readonly string[]
  }>
  /** 真实Tools/MCP adapter负责发现和Schema；Core不注册handler或连接外部服务。 */
  discover(input: {
    identity: PreparationIdentity
    toolNames: readonly string[]
  }, signal: AbortSignal, configuration?: Awaited<ReturnType<CanonicalRunPreparationPorts['configuration']>>): Promise<readonly PreparedToolDefinition[]>
  readonly capabilities: CapabilityPreparationPorts
  /** 纯格式化：更新快照正文固定位置，不重新查询或执行权限编排。
   * original.systemInMessages为true时，system由Canonical主prepare添加，返回值不重复包含system。
   */
  formatPrefix(input: {
    original: PrepareContextInput
    system: string
    snapshot: string
  }): readonly CanonicalMessage[]
}

export interface CompactionPort<Wire> {
  summarize(input: CompactionSummaryInput<Wire>, signal?: AbortSignal): Promise<string>
  recordEmergencySummary?(metadata: {
    reason: 'empty_provider_summary'
    beforeMessages: number
    summaryFingerprint: string
  }): void
}

export interface SummaryGenerationPorts<Wire> extends BranchPorts<Wire> {
  /** Wire协议字段由Provider adapter操作；Harness只决定何时执行哪种有界裁切。 */
  transformProjection(projection: OpaqueProviderProjection<Wire>, stage: 'strip-tool-inputs' | 'trim-oldest-units'): {
    projection: OpaqueProviderProjection<Wire>
    changedMessages: number
  }
}

export interface BranchProviderPort<Wire> {
  /** Provider Adapter 负责wire追加和SDK协议；branch使用独立continuation，绝不提交主Run续接。 */
  complete(input: BranchInput<Wire> & {
    scenario: BranchName
    outputMode: 'text' | 'json'
    maxOutputTokens: number
    cacheSingleflight: boolean
  }, signal?: AbortSignal): Promise<{
    output: Json
    usage: Json
  }>
  isInputRejected(error: unknown): boolean
}

export interface BranchPorts<Wire> extends ContextServices {
  provider: BranchProviderPort<Wire>
  pauseBeforeRetry(attempt: number, signal?: AbortSignal): Promise<void>
  /** 原始异常只交给受限诊断端口；可见消息由Host统一脱敏。 */
  diagnostic(error: unknown, metadata: {
    branch: BranchName
    runFingerprint: string
    attempt: number
  }): void
}

export interface CanonicalFinalizationPort {
  complete(input: CanonicalCompletionInput): Promise<void>
}

export interface StreamSanitizer {
  feed(text: string): string
  flush(): string
  checkpoint?(): SanitizerCheckpoint
  /** 引用由安全Adapter归属到该run/round，原始缓冲文本不进入RunStore。 */
  restore?(checkpoint: Extract<SanitizerCheckpoint, {
    kind: 'reference'
  }>, scope: {
    readonly identity: RunIdentity
    readonly round: number
  }): Promise<void>
}

/**
 * Adapter必须在事务内检查owner、version、lease fencing，原子提交全部字段。
 * calls/inflight/待交互中的input及rawArguments是保密执行意图，可能包含用户显式请求头；
 * Data/Tools必须加密受限保存或使用安全意图引用，状态DTO/日志不得原样公开。
 * 不可用redact修改实际dispatch参数假装完成该存储边界；内存测试Adapter不构成生产验收。
 */
export type SubagentFinal = { childId: string; deliveryRunId?: string } & import('./subagent/contracts.js').DelegatedAgentOutcome

export interface RunStore<C> {
  readSteeredInput?(identity: RunIdentity): Promise<readonly { key: number; text: string; attachments: readonly unknown[]; references: readonly unknown[] }[]>
  readAgentInbox?(identity: RunIdentity): Promise<readonly { id: string; message: string }[]>
  hasPendingShell?(identity: RunIdentity): Promise<boolean>
  hasPendingSubagents?(identity: RunIdentity, excluded?: readonly string[]): Promise<boolean>
  /** 仅在宿主已接通后台等待唤醒时提供。 */
  readBackgroundWaitTarget?(identity: RunIdentity, childId: string): Promise<{
    parentRunId: string
    status: 'queued' | 'running'
  } | null>
  isSubagentPending?(identity: RunIdentity, childId: string): Promise<boolean>
  readSubagentFinals?(identity: RunIdentity): Promise<readonly SubagentFinal[]>

  read(identity: RunIdentity): Promise<RunCheckpoint<C> | null>
  create(checkpoint: RunCheckpoint<C>, lease: Lease, events: readonly RunEvent[]): Promise<void>
  commit(change: {
    readonly identity: RunIdentity
    readonly expectedVersion: number
    readonly lease: Lease
    readonly checkpoint: RunCheckpoint<C>
    /** 本次状态变更沿用上一提交的不可变上下文，存储端可复用对应密文。 */
    readonly reuseCheckpointContext?: boolean
    /** 单个输出增量对应的累积展示正文起点，使用 JavaScript 字符串偏移。 */
    readonly displayTextOffset?: number
    readonly events: readonly RunEvent[]
    /**
     * null只保存Run checkpoint/outbox，不物化Canonical历史或summary baseline。
     * success同事务应用Canonical delta、usage及C中的pending compaction；
     * interruption仅中断delta，不前移summary水位；failed不写history/effects。
     */
    readonly history: {
      readonly outcome: 'success' | 'interruption' | 'silent'
      readonly context: C
      readonly text: string
    } | null
    /** 与新 checkpoint 同事务消费，禁止同一回答重放。 */
    readonly interactionReceipt: string | null
    /** 与父 checkpoint 同一事务消费的子 Run 交付。 */
    readonly subagentFinalIds?: readonly string[]
    readonly inboxMessageIds?: readonly string[]
    readonly steeredInputKeys?: readonly number[]
    readonly agentInboxWaiting?: boolean
    readonly subagentTerminalDelivery?: { parent: RunIdentity; outcome: import('./subagent/contracts.js').DelegatedAgentOutcome }
    readonly subagentWaitChildId?: string | null
  }): Promise<void>
  /** 在终态事务外准备持久化所需的宿主状态。 */
  prepareFinalHistory?(identity: RunIdentity, lease: Lease, history: NonNullable<Parameters<RunStore<C>['commit']>[0]['history']>): Promise<(() => void) | undefined>
  /** 查询已提交 outbox；发布失败后下次恢复可补送，不重新执行业务。 */
  pendingEvents(identity: RunIdentity): Promise<readonly RunEvent[]>
  acknowledgeEvents(identity: RunIdentity, ids: readonly string[]): Promise<void>
}

export interface LeasePort {
  /** 同一owner/session跨run互斥；acquire开始续租，release停止续租，assert验证fence未失效。 */
  acquire(identity: RunIdentity): Promise<Lease | null>
  assert(identity: RunIdentity, lease: Lease): Promise<void>
  release(identity: RunIdentity, lease: Lease): Promise<void>
}

export interface CancellationPort {
  isRequested(identity: RunIdentity): Promise<boolean>
  /** durable marker 必须先于 notify；所有检查都须绑定 owner + run，不能只按 session。 */
  request(identity: RunIdentity): Promise<void>
  notify(identity: RunIdentity): Promise<void>
  /** 一个 run 只订阅一次；dispose 必须移除监听。 */
  subscribe(identity: RunIdentity, listener: () => void): Promise<() => void>
}

export interface ProviderPort<C> {
  stream(request: ProviderRequest<C>): AsyncIterable<ProviderEvent>
  /** 中断的远端请求只有 Adapter 能确定如何续接；不提供时不能自动重发。 */
  recover?(request: ProviderRequest<C>, boundary: ProviderRecoveryBoundary): Promise<NormalizedProviderRecovery | null>
}

export interface ContextPort<C> {
  /** 仅从当前实际保留的可信工具回执读取技能正文指纹。 */
  loadedSkills?(context: C): Promise<Readonly<Record<string, { digest: string; source: 'builtin' | 'user'; ownerFingerprint?: string }>>>
  /** 验证嵌套canonical身份；外层checkpoint身份不能为内部Context背书。 */
  assertIdentity(identity: RunIdentity, context: C): void
  checkpointToolResult(scope: {
    readonly identity: RunIdentity
    readonly round: number
    readonly call: ToolCall
  }, result: ToolResult, signal?: AbortSignal): Promise<ToolResult>
  restoreToolResult(scope: {
    readonly identity: RunIdentity
    readonly round: number
    readonly call: ToolCall
  }, result: ToolResult, signal?: AbortSignal): Promise<ToolResult>
  /** 必须在返回前关闭短事务，不跨 Provider 等待持有数据库连接。 */
  prepare(identity: RunIdentity, signal: AbortSignal): Promise<C | EarlyExit>
  isRoundToolAvailable?(context: C, name: string): boolean
  afterRound(context: C, result: {
    readonly text: string
    readonly calls: readonly ToolCall[]
    readonly continuation?: unknown
    readonly cacheAnchor?: unknown
    readonly contextInput?: number | null
    readonly consumedInitialMedia?: import('./models.js').ConsumedInitialMedia
  }, round: number): Promise<C>
  afterTool(context: C, call: ToolCall, result: ToolResult, round: number): Promise<C>
  resumeInteraction(context: C, pending: PendingInteraction, resolution: InteractionResolution): Promise<C>
  recoverOverflow(context: C, attempt: number, signal: AbortSignal): Promise<{
    readonly context: C
    readonly applied: boolean
  }>
  /** 在 actual usage 达 85% 时的压缩编排；用量未知不触发。 */
  afterUsage(context: C, usage: Usage, signal: AbortSignal, onStart?: () => Promise<void>): Promise<{
    readonly context: C
    readonly applied: boolean
    readonly reason?: 'below_threshold' | 'retry_deferred' | 'failed' | 'no_change' | 'applied' | 'not_applied'
  }>
  appendReminder?(context: C, prompt: string): Promise<C>
  appendSteeredInput?(context: C, input: NonNullable<Awaited<ReturnType<NonNullable<RunStore<C>['readSteeredInput']>>>>, signal?: AbortSignal): Promise<C>
  release?(identity: RunIdentity): Promise<void>
  /**
   * 成功提交后捕获本进程主请求快照并安排标题/摘要/反思；不得重跑业务写入。
   * 可靠Job计划必须由RunStore.history同事务写outbox，此处只做进程快照/通知。
   */
  afterFinal?(identity: RunIdentity, context: C, outcome: {
    readonly status: 'completed'
    readonly text: string
    readonly roundTexts: readonly string[]
    readonly usage: Usage
    readonly hadTools: boolean
    readonly displayTimeline: readonly DisplayItem[]
  }): Promise<void>
}

export interface ExecutionPort {
  execute(scope: RunIdentity & {
    readonly roundId: string
    readonly toolCallId: string
  }, request: ExecutionRequest, signal?: AbortSignal): Promise<ExecutionResult>
}

export interface ToolPort {
  /** 固定 Adapter 只有在 Run 授权且最终工具可用时才解析到业务调用。 */
  unavailableTool?(name: string): { error: string; error_code: string }
  resolveCall?(call: ToolCall, identity: RunIdentity, signal: AbortSignal): Promise<{ call: ToolCall } | { error: string; error_code?: string }>
  /** 可信注册表逐项区分交互/审批；普通同轮调用并行，isolated结果不进入dispatch。 */
  plan?(calls: readonly ToolCall[], identity: RunIdentity): Promise<ToolPlan>
  /** 注册表、权限与 confirm 在调用前检查；通过该参数使用共用 Executor。signal取消后须等待已启动资源清理再settle。提交/远端结果未知必须return unknown，不能抛普通工具错误。 */
  dispatch(call: ToolCall, scope: {
    readonly identity: RunIdentity
    readonly roundId: string
    readonly signal: AbortSignal
    readonly execute: (request: ExecutionRequest) => Promise<ExecutionResult>
    /** 由运行器绑定原租约，工具在异步准备后可再次校验。 */
    readonly assertCurrentRun?: () => Promise<void>
    readonly resolution: InteractionResolution | null
    readonly loadedSkills?: Readonly<Record<string, { digest: string; source: 'builtin' | 'user'; ownerFingerprint?: string }>>
    readonly discoverRelatedTools?: (lookup?: import('../mcp/tool-directory.js').McpToolLookup) => Promise<readonly PreparedToolDefinition[]>
  }): Promise<ToolResult>
  /** 跨进程恢复只查已提交操作收据；未知结果必须明确返回 unknown。 */
  reconcile(call: ToolCall, identity: RunIdentity & {
    readonly roundId: string
  }): Promise<ToolResult>
  /** 仅核对已派发操作的收据，允许短暂等待收据可见。 */
  reconcileAfterUnknown?(call: ToolCall, identity: RunIdentity & { readonly roundId: string }, signal: AbortSignal): Promise<ToolResult>
}

export interface InteractionPort {
  /** 按request.id幂等激活；仅当此门轮到前台时创建/刷新授权prompt，不预激活整批。 */
  activate(identity: RunIdentity, request: PendingInteraction, signal: AbortSignal): Promise<PendingInteraction>
}

export interface ReplyPolicy<C> {
  /** 语言规则、群回复门/verify 等由策略注入，编排和次数限制留在 Harness。 */
  evaluate(text: string, context: C): Promise<'accept' | 'retry' | 'silent'>
  classify?(text: string, context: C, roundFacts?: {
    readonly requiresTools?: boolean
  }): Promise<ReplyFacts>
}

export interface AgentRunnerPorts<C> {
  acceptsAgentInbox?: boolean
  subagentTerminalDelivery?(checkpoint: RunCheckpoint<C>): { parent: RunIdentity; outcome: import('./subagent/contracts.js').DelegatedAgentOutcome } | undefined
  /** 独立执行场景的轮次上限和可信收件箱。 */
  readonly maxRounds?: number

  /** 可选的跨 Host 尽力观测，不参与业务状态或授权。 */
  readonly observation?: AgentObservationPort
  /** 可选普通结构日志；禁止写入正文、工具参数和异常原文。 */
  readonly log?: AgentRunLogPort
  readonly clock: {
    now(): string
  }
  readonly store: RunStore<C>
  readonly leases: LeasePort
  readonly cancellation: CancellationPort
  readonly provider: ProviderPort<C>
  readonly context: ContextPort<C>
  /** Optional serializable view of a prepared context for controlled diagnostics. */
  readonly observationSnapshot?: (context: C) => unknown
  /** Optional authoritative schema lookup for LoopScope validation failures. */
  readonly toolSchemaSnapshot?: (context: C, toolName: string) => unknown
  readonly tools: ToolPort
  readonly interactions: InteractionPort
  readonly execution: ExecutionPort
  readonly reply: ReplyPolicy<C>
  /** 只做注册表/别名归一，不能把模型工具字段当授权；gate编排在Harness。 */
  readonly replyGate?: {
    classifyCall(context: C, call: ToolCall): Promise<ReplyGateCall>
  }
  /** 完成解析/协议清洗由安全适配器承担，不记录原始上游异常。 */
  readonly sanitizeText: (text: string) => string
  readonly createStreamSanitizer: (scope?: {
    readonly identity: RunIdentity
    readonly round: number
  }) => StreamSanitizer
  readonly presentError: (error: unknown) => {
    readonly code: string
    readonly text: string
  }
  /** 可信业务投影只返回可展示的结果；凭据/私有协议材料不得进入返回值。 */
  readonly presentToolResult: (value: unknown, scope: {
    readonly identity: RunIdentity
    readonly round: number
    readonly call: ToolCall
  }) => Promise<unknown>
  /** 可信显示配置。每张新工具卡片只读取一次，状态更新沿用首次标签。 */
  readonly toolLabelOverride?: (name: string) => string | undefined
  readonly publish: (event: RunEvent, signal?: AbortSignal) => Promise<void>
  readonly diagnose: (code: 'publish_failed' | 'release_failed' | 'unsubscribe_failed' | 'context_release_failed' | 'finalization_hook_failed' | 'tool_receipt_failed' | 'run_failed', failure?: {
    readonly identity: RunIdentity
    readonly phase: RunCheckpoint<C>['phase']
    readonly error: unknown
  }) => void
}

/** 单Run模块协作端口；实现仅持有同一份状态、提交器和已启动操作集合。 */
export interface RunCoordination<C> {
  ports: AgentRunnerPorts<C>; identity: RunIdentity; controller: AbortController; state: RunCheckpoint<C> | undefined; lease: Lease | null; finalized: boolean; persistenceUncertain: boolean; dispatchedCalls: Set<string>; uncertainExecutions: Set<string>; dispatchKey(call: ToolCall): string
  commit(patch: Partial<RunCheckpoint<C>>, type?: RunEvent['type'], payload?: Readonly<Record<string, unknown>>, history?: {
    readonly outcome: 'success' | 'interruption' | 'silent'
    readonly context: C
    readonly text: string
  } | null, interactionReceipt?: string | null, subagentFinalIds?: readonly string[], inboxMessageIds?: readonly string[], steeredInputKeys?: readonly number[]): Promise<RunEvent | null>
  checkCancellation(): Promise<void>
  finish(status: 'completed' | 'cancelled' | 'failed' | 'unknown', code: string | null, text: string, silent?: boolean): Promise<RunEvent>
  executeTool(call: ToolCall, resolving: InteractionResolution | null, signal?: AbortSignal, waitForCleanup?: boolean): Promise<ToolResult>
  applyTool(call: ToolCall, result: ToolResult, advance?: boolean, consumeInteractionId?: string): Promise<RunEvent>
  activateNextInteraction(): Promise<RunEvent | null>
  closeInteractions(status: 'cancelled' | 'error', additional?: readonly import("./index.js").PendingInteraction[]): AsyncGenerator<RunEvent>
  completeResolutionClosure(): AsyncGenerator<RunEvent>
  parallelBatch(calls: readonly ToolCall[], limit: number): AsyncGenerator<RunEvent, readonly DispatchOutcome<ToolResult>[]>
  encodeResult(call: ToolCall, result: ToolResult, round?: number): Promise<ToolResult>
  hydrateResult(call: ToolCall, result: ToolResult): Promise<ToolResult>
  cacheResult(call: ToolCall, result: ToolResult, mode?: 'replay' | 'subagent_timeout'): Promise<ToolResult>
  stoppedResult(call: ToolCall, status: 'cancelled' | 'deferred'): ToolResult
  closeTools(currentStatus: 'cancelled' | 'error', remainingStatus: 'cancelled' | 'deferred'): AsyncGenerator<RunEvent>
}
