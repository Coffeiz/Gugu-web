import { parseDesktopTrashCommand } from '../../runtime/desktop-shell-trash.js'
import { shellOperationDescription } from '../shell-activity.js'
import { toolNames } from '../sessions/tool-labels.js'
import { canonicalAgentToolName } from '../tools/configuration.js'
import { dedupeDeleteItemTargets, deleteItemInputSchema, describeDeleteItemTargets, normalizeDeleteItemTargets } from '../tools/files/delete-item.js'
import { randomUUID } from 'node:crypto'
import { isAbsolute } from 'node:path'
import { sql, type Kysely, type Transaction } from 'kysely'
import { nowUtc } from '../../data/codec.js'
import { services } from '../../data/repositories.js'
import { describeClientDeleteTargets } from '../tools/clients/index.js'
import { CoreError, dataContext } from '../../contracts/index.js'
import type { Database } from '../../data/schema.js'
import type { PendingInteraction, RunIdentity } from '../models.js'
import { createConfirmationGate, type ConfirmationBinding, type ConfirmationClaimReference, type ConfirmationIntent } from '../tools/confirmation.js'
import { canvasConfirmationLabels } from '../tools/canvas/index.js'
import { describeCalendarDeleteTargets } from '../tools/calendar/index.js'
import { describeScheduledTaskDeleteTargets } from '../tools/scheduled-tasks/index.js'
import { describeProjectDeleteTargets } from '../tools/projects/delete-project.js'
import type { AgentPromptSpec } from './prompt-description.js'

export function createSqliteToolConfirmation(
  db: Kysely<Database>,
  authorize: (db: Kysely<Database>, identity: RunIdentity, signal: AbortSignal) => Promise<boolean>,
  action: 'generate_image' | 'delete_scheduled_task' | 'delete_event' | 'delete_client' | 'delete_skill' | 'delete_knowledge' | 'organize_mail' | 'unpin_message' | 'remove_mcp_server' | 'update_mcp_server' | 'add_mcp_server' | 'call_mcp_tool' | 'shell' | 'background_task' | 'open_item' | 'send_item' | 'delete_item' | 'delete_project' | 'view_media' | 'send_email' | keyof typeof canvasConfirmationLabels,
  describeTarget?: (tx: Transaction<Database>, identity: RunIdentity, input: unknown,
    snapshot: { targetsDigest: string; versionsDigest: string }) => Promise<string | Pick<AgentPromptSpec, 'body' | 'context'>>,
) {
  const purpose = 'action'
  const authorizationEpoch = 'desktop-local-v1'
  const owner = (identity: RunIdentity) => dataContext(identity.ownerId).ownerId.replaceAll('-', '')
  const run = (identity: RunIdentity) => sql`user_id=${owner(identity)} AND session_id=${identity.sessionId} AND run_id=${identity.runId}`
  const matches = (binding: ConfirmationBinding) => sql`${run(binding)}
    AND round_id=${binding.roundId} AND tool_call_id=${binding.toolCallId}
    AND tool_name=${binding.toolName} AND input_digest=${binding.normalizedInputDigest} AND action=${action}`

  const gate = createConfirmationGate({
    now: Date.now,
    async authorize(binding, requestedPurpose, requestedAction, signal) {
      return requestedPurpose === purpose && requestedAction === action && (action === 'call_mcp_tool' ? binding.toolName.startsWith('mcp_') : canonicalAgentToolName(binding.toolName) === canonicalAgentToolName((action === 'remove_mcp_server' || action === 'update_mcp_server' || action === 'add_mcp_server') ? 'manage_mcp_servers' : action))
        && await authorize(db, binding, signal) ? authorizationEpoch : null
    },
    async prepare(binding, snapshot, signal) {
      const intent: ConfirmationIntent = {
        schemaVersion: 2, binding, intentId: randomUUID(), interactionId: randomUUID(), operationId: randomUUID(),
        purpose, action, targetsDigest: snapshot.targetsDigest, versionsDigest: snapshot.versionsDigest,
        authorizationEpoch, expiresAt: Date.now() + 300_000,
      }
      await db.transaction().execute(async tx => {
        if (!await authorize(tx, binding, signal)) throw new CoreError('conflict', '确认权限已失效')
        await sql`INSERT INTO desktop_agent_confirmation_intents
          (user_id,session_id,run_id,interaction_id,intent_id,operation_id,round_id,tool_call_id,tool_name,
           input_digest,action,targets_digest,versions_digest,authorization_epoch,expires_at)
          VALUES (${owner(binding)},${binding.sessionId},${binding.runId},${intent.interactionId},${intent.intentId},
            ${intent.operationId},${binding.roundId},${binding.toolCallId},${binding.toolName},
            ${binding.normalizedInputDigest},${action},${intent.targetsDigest},${intent.versionsDigest},
            ${authorizationEpoch},${intent.expiresAt})`.execute(tx)
      })
      return intent
    },
    async inspect(ref, binding) {
      const { rows: [row] } = await sql<{ targetsDigest: string; versionsDigest: string }>`
        SELECT targets_digest AS "targetsDigest", versions_digest AS "versionsDigest"
        FROM desktop_agent_confirmation_intents WHERE ${matches(binding)} AND intent_id=${ref.intentId}
          AND interaction_id=${ref.interactionId} AND operation_id=${ref.operationId} AND claimed_at IS NULL`.execute(db)
      return row ?? null
    },
    async load(binding, ref) {
      const { rows: [row] } = await sql<{
        intent_id: string; operation_id: string; targets_digest: string; versions_digest: string
        authorization_epoch: string; expires_at: number
      }>`SELECT intent_id, operation_id, targets_digest, versions_digest, authorization_epoch, expires_at
        FROM desktop_agent_confirmation_intents WHERE ${matches(binding)} AND interaction_id=${ref.interactionId}
          AND receipt_id=${ref.receiptId} AND claimed_at IS NULL`.execute(db)
      if (!row) return null
      const emailReply = action === 'send_email' ? (await sql<{ submission: unknown; editable: number }>`
        SELECT json_extract(p.schema_json,'$.resolved_result.email_submission') AS submission,
          json_extract(p.schema_json,'$.context.email_compose.enabled') AS editable
        FROM agent_interaction_bindings b
        JOIN interaction_prompts p ON p.id=b.prompt_id AND p.user_id=b.user_id AND p.session_id=b.session_id
        WHERE b.user_id=${owner(binding)} AND b.session_id=${binding.sessionId} AND b.run_id=${binding.runId}
          AND b.interaction_id=${ref.interactionId} AND b.tool_call_id=${binding.toolCallId} AND p.status='resolved'
      `.execute(db)).rows[0] : null
      if (action === 'send_email' && (!emailReply || emailReply.editable && typeof emailReply.submission !== 'string')) return null
      const emailSubmission = emailReply?.submission
      const shared = { schemaVersion: 2, binding, intentId: row.intent_id, interactionId: ref.interactionId,
        purpose, action, expiresAt: row.expires_at }
      return {
        intent: { ...shared, operationId: row.operation_id, targetsDigest: row.targets_digest,
          versionsDigest: row.versions_digest, authorizationEpoch: row.authorization_epoch },
        ...(typeof emailSubmission === 'string' ? { emailSubmission: JSON.parse(emailSubmission) } : {}),
        receipt: { ...shared, receiptId: ref.receiptId, status: 'approved' },
      }
    },
  }, { purpose, action })

  return {
    gate,
    async claim(tx: Transaction<Database>, ref: ConfirmationClaimReference, signal: AbortSignal) {
      if (ref.purpose !== purpose || ref.action !== action || ref.authorizationEpoch !== authorizationEpoch
        || !await authorize(tx, ref.binding, signal)) return false
      const now = Date.now()
      const { rows } = await sql`UPDATE desktop_agent_confirmation_intents SET claimed_at=${now}
        WHERE ${matches(ref.binding)} AND intent_id=${ref.intentId} AND interaction_id=${ref.interactionId}
          AND operation_id=${ref.operationId} AND receipt_id=${ref.receiptId} AND claimed_at IS NULL
          AND targets_digest=${ref.targetsDigest} AND versions_digest=${ref.versionsDigest}
          AND authorization_epoch=${ref.authorizationEpoch} AND expires_at=${ref.expiresAt} AND expires_at>${now}
        RETURNING intent_id`.execute(tx)
      return rows.length === 1
    },
    async describe(tx: Transaction<Database>, identity: RunIdentity, request: PendingInteraction): Promise<AgentPromptSpec> {
      const { rows: [snapshot] } = await sql<{ targetsDigest: string; versionsDigest: string }>`
        SELECT targets_digest AS "targetsDigest", versions_digest AS "versionsDigest" FROM desktop_agent_confirmation_intents
        WHERE ${run(identity)} AND interaction_id=${request.id} AND action=${action} AND tool_name=${request.toolCall.name}
          AND tool_call_id=${request.toolCall.id} AND expires_at>${Date.now()} AND receipt_id IS NULL`.execute(tx)
      if (!snapshot) throw new CoreError('conflict', '确认意图已失效')
      const input = request.toolCall.input
      let summary: string
      let context: AgentPromptSpec['context'] = {}
      if (action === 'background_task') {
        if (!input || typeof input !== 'object' || !('task_id' in input) || typeof input.task_id !== 'string')
          throw new CoreError('invalid_request', '后台任务无效')
        summary = '停止后台任务及其所有子进程：' + input.task_id
      } else if (action === 'shell') {
        if (!input || typeof input !== 'object' || !('command' in input) || typeof input.command !== 'string')
          throw new CoreError('invalid_request', 'Shell 命令无效')
        const command = input.command.trim()
        const workdir = 'workdir' in input && typeof input.workdir === 'string' && input.workdir !== '.' ? input.workdir : undefined
        const trash = parseDesktopTrashCommand(command)
        const label = toolNames['zh-CN'].shell
        const description = shellOperationDescription(input)
        const action = trash.kind === 'trash'
          ? `${label}，将以下目标移入系统废纸篓：\n${trash.paths.join('\n')}`
          : `${label}`
        const executionScope = snapshot.targetsDigest.startsWith('host:')
          ? '执行范围：宿主机。确认后此会话可在未来 30 分钟复用宿主机授权。'
          : snapshot.targetsDigest.startsWith('sandbox:')
            ? '执行范围：隔离环境。确认后此会话可在未来 30 分钟复用当前隔离范围授权，网络仍受隔离策略限制。'
            : undefined
        summary = [action, executionScope, workdir ? `工作目录：${workdir}` : '工作目录：当前会话工作区', `命令：${command}`,
          description && `操作说明：${description}`].filter(Boolean).join('\n')
      } else if (action === 'call_mcp_tool') {
        summary = `调用 MCP 工具「${request.toolCall.name}」`
      } else if (action === 'view_media') {
        if (!input || typeof input !== 'object' || !('path' in input) || typeof input.path !== 'string' || !isAbsolute(input.path))
          throw new CoreError('invalid_request', '本机媒体路径无效')
        summary = `读取本机媒体并用于当前任务：${input.path}\n允许此会话在未来 30 分钟访问宿主机文件。`
      } else if (action === 'open_item' || action === 'send_item') {
        const target = input && typeof input === 'object'
          ? ('item' in input ? input.item : 'path' in input ? input.path : undefined) : undefined
        if (typeof target !== 'string' || !isAbsolute(target))
          throw new CoreError('invalid_request', '本机文件路径无效')
        const actionLabel = action === 'send_item' ? '发送引用' : input && typeof input === 'object'
          && 'reference_only' in input && input.reference_only === true ? '引用' : '打开'
        summary = `${actionLabel}本机文件：${target}\n允许此会话在未来 30 分钟打开本机文件。`
      } else if (action === 'delete_item') {
        if (!input || typeof input !== 'object')
          throw new CoreError('invalid_request', '废纸篓目标无效')
        const parsed = deleteItemInputSchema.safeParse(input)
        if (!parsed.success) throw new CoreError('invalid_request', '废纸篓目标无效')
        summary = `将以下目标移入系统废纸篓：\n${describeDeleteItemTargets(dedupeDeleteItemTargets(normalizeDeleteItemTargets(parsed.data)), '系统废纸篓')}`
      } else if (action === 'delete_project') {
        const input = request.toolCall.input
        const projects = services(tx, owner(identity), 'sqlite', nowUtc).projects
        const ids: number[] = []
        if (input && typeof input === 'object' && Array.isArray((input as { project_ids?: unknown }).project_ids)) {
          for (const id of (input as { project_ids: unknown[] }).project_ids)
            if (typeof id === 'number' && Number.isSafeInteger(id)) ids.push(id)
        } else if (input && typeof input === 'object' && typeof (input as { project_id?: unknown }).project_id === 'number')
          ids.push((input as { project_id: number }).project_id)
        const rows = []
        for (const id of ids) {
          const project = await projects.get(id)
          if (project) rows.push(project)
        }
        if (!rows.length && input && typeof input === 'object' && typeof (input as { project?: unknown }).project === 'string') {
          const found = await projects.findByName((input as { project: string }).project)
          // 与 resolveProject 选择顺序保持一致：优先未归档项目，避免描述与实际执行目标不一致。
          const active = found.filter(project => !project.archived)
          rows.push(...(active.length ? active : found).slice(0, 1))
        }
        summary = rows.length ? describeProjectDeleteTargets(rows) : '删除项目（目标未能解析，请重新指定）'
      } else if (action === 'delete_event') {
        summary = await describeCalendarDeleteTargets({ db: tx, backend: 'sqlite' }, identity.ownerId, input, snapshot)
      } else if (action === 'delete_client') {
        summary = await describeClientDeleteTargets(services(tx, owner(identity), 'sqlite', nowUtc), input, snapshot)
      } else if (action === 'organize_mail') {
        const item = input as { target: 'trash' | 'archive' | 'read' | 'unread'; uid: number; account: string }
        const label = { trash: '移入垃圾箱', archive: '归档', read: '标为已读', unread: '标为未读' }[item.target]
        summary = `${label} · 邮箱 ${item.account} · 邮件 UID ${item.uid}`
      } else if (action === 'unpin_message') {
        if (!describeTarget) throw new CoreError('conflict', '置顶确认不可用')
        const description = await describeTarget(tx, identity, input, snapshot)
        summary = typeof description === 'string' ? description : description.body
      } else if (action === 'delete_skill') {
        if (!describeTarget) throw new CoreError('conflict', '文件技能删除确认不可用')
        summary = await describeTarget(tx, identity, input, snapshot).then(value => typeof value === 'string' ? value : value.body)
      } else if (action === 'generate_image' || action === 'delete_knowledge' || action === 'remove_mcp_server' || action === 'update_mcp_server' || action === 'add_mcp_server') {
        if (!describeTarget) throw new CoreError('conflict', '目标确认不可用')
        summary = await describeTarget(tx, identity, input, snapshot).then(value => typeof value === 'string' ? value : value.body)
      } else if (action === 'delete_scheduled_task') {
        summary = await describeScheduledTaskDeleteTargets(tx, owner(identity), input, snapshot)
      } else if (action === 'send_email') {
        if (!describeTarget) throw new CoreError('conflict', '邮件发送确认不可用')
        const description = await describeTarget(tx, identity, input, snapshot)
        summary = typeof description === 'string' ? description : description.body
        if (typeof description !== 'string') context = description.context
      } else {
        summary = canvasConfirmationLabels[action]
      }
      return { kind: 'confirm', title: action === 'send_email' ? '请确认发送邮件' : '请确认操作', body: summary, context, options: [
        { id: 'confirm', label: action === 'send_email' ? '确认发送' : '确认', actionType: 'confirm' },
        { id: 'cancel', label: '取消', actionType: 'cancel' },
      ], expiresMinutes: 5 }
    },
  }
}

/** 子运行的描述从同一条已准备的确认意图解析，工具入参无法选择确认策略。 */
export async function describeSqliteDelegatedConfirmation(tx: Transaction<Database>, identity: RunIdentity, request: PendingInteraction) {
  const { rows: [intent] } = await sql<{ action: Parameters<typeof createSqliteToolConfirmation>[2] }>`
    SELECT action FROM desktop_agent_confirmation_intents
    WHERE user_id=${dataContext(identity.ownerId).ownerId.replaceAll('-', '')}
      AND session_id=${identity.sessionId} AND run_id=${identity.runId}
      AND interaction_id=${request.id} AND tool_call_id=${request.toolCall.id}
      AND tool_name=${request.toolCall.name} AND receipt_id IS NULL AND expires_at>${Date.now()}
  `.execute(tx)
  if (!intent) throw new CoreError('conflict', '子运行确认意图已失效')
  return createSqliteToolConfirmation(tx, async () => false, intent.action).describe(tx, identity, request)
}
