export interface ProjectionIdentity {
  areaRevision: number
  areaDigest: string
  entryCount: number
  prefixDigest: string
  modelIdentity: string
}

export interface OpaqueProviderProjection<Wire> extends ProjectionIdentity {
  /** Wire 只能交给同协议 Provider，不得反向当作 Canonical。 */
  wire: Wire
  dynamicTailSize: number
}

/** Canonical 层只持有语义和稳定引用，不持有 Provider wire、授权材料或数据库连接。 */
export type Json = null | boolean | number | string | Json[] | {
  [key: string]: Json
}

export type Block = {
  type: string;
  [key: string]: Json
}

export interface CanonicalMessage {
  role: string
  content: Json
  [key: string]: Json
}

export interface RunIdentity {
  readonly ownerId: string
  readonly sessionId: string
  readonly runId: string
}

export interface Usage {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
  /** 同一请求实际输入，包含缓存；缺失时不得估算。 */
  readonly contextInput: number | null
}

export interface ProviderCursor {
  /** 归一流内的连续序号，不是run级事件序号。 */
  readonly sequence: number
  /** 仅稳定、非敏感的重放引用；凭据/原生私有块须在Provider安全存储。 */
  readonly reference: string | null
}

export interface ToolCall {
  readonly id: string
  readonly name: string
  readonly input: unknown
  readonly rawArguments?: string
  readonly responsesItemId?: string
  /** 由可信 Run 解析后设置，使持久恢复仍能复核转发入口。 */
  readonly adapter?: 'call_tool'
  /** Provider 已确认参数不是合法对象；保留调用以反馈模型，禁止派发空参数。 */
  readonly parseError?: 'invalid_json' | 'not_object'
}

/** 首轮模型实际消费的内联图片；由Harness校验revision并修订Canonical，Provider不改ledger。 */
export interface ConsumedInitialMedia {
  readonly expectedRevision: number
  readonly entryIds: readonly string[]
}

export type ProviderEvent = {
  readonly cursor?: ProviderCursor
} & ({
  readonly type: 'token'
  readonly text: string
} | {
  readonly type: 'thinking'
} | {
  readonly type: 'usage'
  readonly usage: Usage
} | {
  readonly type: 'diagnostic'
  readonly data: unknown
} | {
  readonly type: 'retry'
  readonly interruption?: { hasText: boolean; hasToolDraft: boolean; recoveryAttempted: boolean }
  readonly attempt: number
  readonly maxRetries: number
  readonly nextRetryMs: number
  readonly errorCode: string
} | {
  readonly type: 'complete'
  readonly text: string
  readonly calls: readonly ToolCall[]
  readonly continuation?: unknown
  readonly cacheAnchor?: unknown
  readonly consumedInitialMedia?: ConsumedInitialMedia
  readonly finishReason?: string | null
  readonly incompleteReason?: string | null
  readonly requiresTools?: boolean
} | {
  readonly type: 'error'
  readonly error: unknown
  readonly contextOverflow?: boolean
})
