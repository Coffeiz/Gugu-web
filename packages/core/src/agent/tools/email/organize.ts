import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { Json, RunIdentity } from '../../models.js'
import type { ToolDefinition } from '../contracts.js'
import type { Kysely, Transaction } from 'kysely'
import type { Database } from '../../../data/schema.js'
import type { createConfirmationGate, ConfirmationClaimReference } from '../confirmation.js'

const schema = z.strictObject({
  account: z.uuid(), validity: z.string().regex(/^\d{1,24}$/), uid: z.number().int().positive().max(0xffffffff),
  target: z.enum(['archive', 'trash', 'read', 'unread']),
})
const failed = { kind: 'completed', successful: false, mutated: false, value: { error: '邮件或确认已失效，请重新查询' } } as const

export function createOrganizeMailTool(
  db: Kysely<Database>,
  confirmation: {
    gate: ReturnType<typeof createConfirmationGate>
    claim(tx: Transaction<Database>, reference: ConfirmationClaimReference, signal: AbortSignal): Promise<boolean>
  },
  operate: (identity: RunIdentity, request: Record<string, unknown>, signal: AbortSignal) => Promise<{ version: string; subject: string }>,
): ToolDefinition {
  return {
    definition: { name: 'organize_mail', schema: { type: 'function', function: {
      name: 'organize_mail', description: '用 list_mail 返回的账户、validity 和 uid 整理一封收件箱邮件。须确认，不永久删除。',
      parameters: z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, Json>,
    } } },
    effect: 'write', destructive: true, requiresInteraction: true, confirmationReplay: true,
    validate: input => schema.safeParse(input),
    async execute(input, scope, call) {
      const request = schema.parse(input)
      const { signal } = scope
      signal.throwIfAborted()
      const item = await operate(scope.identity, request, signal)
      const digest = createHash('sha256').update(JSON.stringify(request)).digest('hex')
      const label = { trash: '移入垃圾箱', archive: '归档', read: '标为已读', unread: '标为未读' }[request.target]
      const snapshot = { targetsDigest: digest, versionsDigest: item.version,
        displaySummary: label + '「' + item.subject + '」' }
      if (!scope.resolution) {
        const result = await confirmation.gate.prepare(call, scope, digest, snapshot)
        return result.ok ? { kind: 'waiting', interaction: result.value } : failed
      }
      const result = await confirmation.gate.verify(call, scope, digest, snapshot)
      if (!result.ok || !await db.transaction().execute(tx => confirmation.claim(tx, result.value, signal))) return failed
      signal.throwIfAborted()
      // 先持久消费确认，再请求 IMAP。网络中断时不能推断失败或重放移动。
      await operate(scope.identity, { ...request, version: item.version }, signal)
      return { kind: 'completed', successful: true, mutated: true, value: { target: request.target } }
    },
  }
}
