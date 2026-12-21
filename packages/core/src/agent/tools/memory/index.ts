import { GROUP_PROFILE_TYPES, internalId } from '../../../memory/im-maintenance-apply.js'
import { randomBytes } from 'node:crypto'
import { strip } from '../../../shared/values.js'
import { applyRememberEdit, PROFILE_TYPES, type RememberInput, type MemoryRow } from '../../memory/remember.js'
import { z } from 'zod'
import type { RunIdentity, ToolResult } from '../../models.js'
import type { ToolDefinition } from '../contracts.js'
import type { MemorySearchRequest } from '../../rag/memory-search.js'
import { MemorySearchAccessError } from '../../rag/memory-search.js'

export interface MemorySearchPort {
  search(identity: RunIdentity, request: MemorySearchRequest, signal: AbortSignal): Promise<Record<string, unknown>>
}

const schema = z.object({
  query: z.string(),
  scope: z.enum(['auto', 'current_group', 'all_my_groups', 'private_memory']).optional(),
  source: z.enum(['all', 'profile', 'pattern', 'daily', 'memory']).optional(),
  strategy: z.enum(['auto', 'bm25', 'embedding']).optional(),
  limit: z.number().int().min(1).max(25).optional(),
}).passthrough()

/** 公开搜索只接受范围选择，不接受 owner/group/member 身份字段。 */
export function createMemorySearchTool(port: MemorySearchPort): ToolDefinition {
  return {
    definition: { name: 'search_memory', schema: { type: 'function', function: { name: 'search_memory',
      description: '搜索个人或已授权群聊记忆；记忆索引更新可能有短暂延迟。',
      parameters: { type: 'object', properties: {
        query: { type: 'string' }, scope: { type: 'string', enum: ['auto', 'current_group', 'all_my_groups', 'private_memory'] },
        source: { type: 'string', enum: ['all', 'profile', 'pattern', 'daily', 'memory'] },
        strategy: { type: 'string', enum: ['auto', 'bm25', 'embedding'] }, limit: { type: 'integer', minimum: 1, maximum: 25 },
      }, required: ['query'] } } } }, effect: 'read', validate: input => schema.safeParse(input),
    async execute(input, scope) {
      try {
        const value = await port.search(scope.identity, input as MemorySearchRequest, scope.signal)
        scope.signal.throwIfAborted()
        return { kind: 'completed', successful: true, mutated: false, value }
      } catch (error) {
        if (!(error instanceof MemorySearchAccessError)) throw error
        return { kind: 'completed', successful: false, mutated: false, executed: true, value: { error: error.message } }
      }
    },
  }
}

export interface RememberMemoryPort {
  resolveGroup?(identity: RunIdentity, signal?: AbortSignal): Promise<RememberInput['group'] | null>
  /** 原子读取和比较更新 owner 文件，以 Run 调用坐标记收据，并推进索引/向量更新。 */
  mutate(identity: RunIdentity & { roundId: string; toolCallId: string }, input: RememberInput, signal: AbortSignal,
    edit: (rows: readonly MemoryRow[]) => ReturnType<typeof applyRememberEdit>): Promise<ToolResult>
  reconcile(identity: RunIdentity & { roundId: string; toolCallId: string }, input: RememberInput): Promise<ToolResult>
}

const rememberSchema = z.object({
  text: z.string().optional(), target: z.enum(['profile', 'pattern']).optional(),
  type: z.enum(PROFILE_TYPES).optional(), importance: z.number().int().min(1).max(5).optional(),
  remove: z.array(z.string()).optional(),
}).strict()

const groupSchema = rememberSchema.extend({
  scope: z.enum(['current_group', 'private_memory']).optional(),
  type: z.enum([...new Set([...GROUP_PROFILE_TYPES, ...PROFILE_TYPES])]).optional(),
}).refine(input => input.scope === 'private_memory'
  ? !input.type || PROFILE_TYPES.some(type => type === input.type)
  : input.target !== 'pattern' && input.importance === undefined && !internalId.test(input.text ?? '')
    && (!input.type || GROUP_PROFILE_TYPES.some(type => type === input.type)),
{ message: '群画像仅支持群类型和 profile，个人画像或行为模式需指定 private_memory' })

export function createRememberTool(port: RememberMemoryPort, nowSeconds: () => number): ToolDefinition {
  const inGroup = Boolean(port.resolveGroup)
  const schema = inGroup ? groupSchema : rememberSchema
  async function resolve(raw: unknown, identity: RunIdentity, signal?: AbortSignal): Promise<RememberInput | null> {
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return null
    const { scope, ...input } = parsed.data as z.infer<typeof groupSchema>
    const group = inGroup && scope !== 'private_memory' ? await port.resolveGroup!(identity, signal) : null
    if (inGroup && scope !== 'private_memory' && (!group || group.scope_type !== 'group' || group.owner_user_id !== identity.ownerId)) return null
    return { ...input, ...(group ? { group } : {}), target: input.target ?? 'profile',
      text: strip(input.text ?? ''), remove: (input.remove ?? []).map(strip).filter(Boolean) }
  }
  return {
    definition: { name: 'remember', schema: { type: 'function', function: {
      name: 'remember', description: inGroup
        ? '记住或忘记信息。默认写当前群画像，群规用 type=rule。仅明确要求记到主人个人记忆时指定 scope=private_memory。'
        : '记住或忘记个人信息。默认写入画像，也可写行为模式。可先用 search_memory 查找需要删除的条目。',
      parameters: { type: 'object', properties: {
        ...(inGroup ? { scope: { type: 'string', enum: ['current_group', 'private_memory'], default: 'current_group',
          description: '当前群仅支持 profile，个人记忆支持 profile 或 pattern。remove 仅作用于所选范围。' } } : {}),
        text: { type: 'string' }, target: { type: 'string', enum: ['profile', 'pattern'] },
        type: { type: 'string', enum: inGroup ? [...new Set([...GROUP_PROFILE_TYPES, ...PROFILE_TYPES])] : [...PROFILE_TYPES],
          ...(inGroup ? { description: `群画像：${GROUP_PROFILE_TYPES.join('、')}。个人画像：${PROFILE_TYPES.join('、')}。` } : {}) }, importance: { type: 'integer', minimum: 1, maximum: 5 },
        remove: { type: 'array', items: { type: 'string' } },
      } },
    } } },
    effect: 'write', validate: input => schema.safeParse(input),
    async execute(raw, scope, call) {
      scope.signal.throwIfAborted()
      const input = await resolve(raw, scope.identity, scope.signal)
      if (!input) return { kind: 'completed', successful: false, mutated: false, value: { error: '当前记忆范围不可用' } }
      if (!input.text && !input.remove.length) return { kind: 'completed', successful: false, mutated: false,
        value: { error: '需要提供要记住的内容 text，或要忘记的条目列表 remove' } }
      return port.mutate({ ...scope.identity, roundId: scope.roundId, toolCallId: call.id }, input, scope.signal,
        rows => applyRememberEdit(rows, input, nowSeconds(), () => randomBytes(3).toString('hex')))
    },
    async reconcile(raw, identity, call) {
      const input = await resolve(raw, identity)
      return input ? port.reconcile({ ...identity, toolCallId: call.id }, input) : { kind: 'unknown' }
    },
  }
}
