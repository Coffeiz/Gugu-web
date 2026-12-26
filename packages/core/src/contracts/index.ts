import { z } from 'zod'
import { CoreError } from './error.js'
export { agentChatClientMessageIdSchema, agentChatLocaleSchema, agentChatRunIdSchema, agentChatSessionReceiptSchema, type AgentChatSessionReceipt } from './agent-chat.js'
export { CoreError, isCoreError, type ErrorCode } from './error.js'

export const DEFAULT_LLM_CONTEXT_TOKENS = 256_000
export const DEFAULT_LLM_OUTPUT_TOKENS = 51_200

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type Fields = Record<string, unknown>
export const ownerSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
export const operationSchema = z.string().uuid()
export const frameSchema = z.strictObject({
  v: z.union([z.literal(1), z.literal(2)]),
  id: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  method: z.string(),
  params: z.record(z.string(), z.unknown()),
  operation_id: operationSchema.optional(),
  accept_chunks: z.literal(true).optional(),
})

export const requestJsonSchema = z.toJSONSchema(frameSchema, { io: 'input' })
export interface DataContext {
  readonly ownerId: string
}
export function dataContext(ownerId: string): DataContext {
  return Object.freeze({ ownerId: ownerSchema.parse(ownerId).toLowerCase() })
}

export interface RequestIdentity {
  readonly userId: string
  readonly securityVersion: number
}

/** Trusted HTTP identity paired with the only data scope the request may use. */
export interface RequestContext {
  readonly identity: RequestIdentity
  readonly data: DataContext
}

export function requestContext(identity: RequestIdentity): RequestContext {
  if (!Number.isSafeInteger(identity.securityVersion) || identity.securityVersion < 1)
    throw new CoreError('invalid_request', '用户安全版本无效')
  const normalized = Object.freeze({
    userId: ownerSchema.parse(identity.userId).toLowerCase(),
    securityVersion: identity.securityVersion,
  })
  return Object.freeze({ identity: normalized, data: dataContext(normalized.userId) })
}

export interface Todo {
  id: string
  text?: string
  done?: boolean
  [key: string]: unknown
}
export interface Stage {
  key: string
  label: string
  todos?: Todo[]
  [key: string]: unknown
}
export interface ProjectRecord {
  id: number
  user_id: string
  name: string
  summary: string | null
  client: string | null
  contact_id?: number | null
  status: string
  start_date: string | null
  deadline: string | null
  color: string
  progress: number
  stages_json: string
  current_stage: string | null
  priority: string | null
  version: number
  archived: boolean
  done_at: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}
export interface ClientFields {
  name: string
  email?: string | null
  phone?: string | null
  address?: string | null
  notes?: string
}
export interface ClientRecord {
  id: number
  user_id: string
  name: string
  email: string | null
  phone: string | null
  address?: string | null
  notes: string
  created_at: string
}

export type ClientSummary = Omit<ClientRecord, 'user_id' | 'created_at'>

export { isMiniMaxAnthropicEndpointMigration } from '../byok/contracts.js'
