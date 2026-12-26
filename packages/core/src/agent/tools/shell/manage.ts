import { createHash } from 'node:crypto'
import type { ToolDefinition } from '../contracts.js'
import type { ConfirmationClaimReference, createConfirmationGate } from '../confirmation.js'
import { type BackgroundShell, taskQuery } from './tasks.js'

export function manageBackground(
  tasks: BackgroundShell,
  gate: ReturnType<typeof createConfirmationGate>,
  claim: (ref: ConfirmationClaimReference, signal: AbortSignal) => Promise<boolean>,
): ToolDefinition {
  return {
    definition: {
      name: 'background_task',
      schema: {
        type: 'function',
        function: {
          name: 'background_task',
          description:
            '管理当前会话的后台 Shell。list 列出任务，status 查询状态，logs 读取输出，cancel 请求确认后停止整组。除 list 外必须传 task_id。',
          parameters: {
            type: 'object',
            additionalProperties: false,
            required: ['action'],
            properties: {
              action: { type: 'string', enum: ['list', 'status', 'logs', 'cancel'] },
              task_id: { type: 'string' },
              stream: { type: 'string', enum: ['both', 'stdout', 'stderr'] },
              offset: { type: 'integer', minimum: 0 },
              tail_chars: { type: 'integer', minimum: 1, maximum: 20000, default: 4000 },
            },
          },
        },
      },
    },
    effect: 'write',
    destructive: true,
    requiresInteraction: true,
    confirmationReplay: true,
    effectForInput: (raw) => (taskQuery.safeParse(raw).data?.action === 'cancel' ? 'write' : 'read'),
    validate: (raw) => taskQuery.safeParse(raw),
    async execute(raw, scope, call) {
      const query = taskQuery.parse(raw)
      const cancel = query.action === 'cancel'
      const reject = (error: string) => ({
        kind: 'completed' as const,
        value: { error },
        executed: false,
        successful: false,
        mutated: false,
      })
      if (cancel) {
        const id = query.task_id!
        const state = await tasks.query(scope.identity, { action: 'status', task_id: id })
        if (
          !state ||
          typeof state !== 'object' ||
          !('status' in state) ||
          !['running', 'queued'].includes(String(state.status))
        )
          return reject('后台任务不存在或已结束')
        const hash = (text: string) => createHash('sha256').update(text).digest('hex')
        const snapshot = {
          targetRefs: { task: [id] },
          targetsDigest: hash(id),
          versionsDigest: hash(id),
          displaySummary: '停止后台任务及其所有子进程：' + id,
        }
        const digest = hash(JSON.stringify(query))
        if (!scope.resolution) {
          const prepared = await gate.prepare(call, scope, digest, snapshot)
          return prepared.ok ? { kind: 'waiting', interaction: prepared.value } : reject('无法申请停止确认')
        }
        const approved = await gate.verify(call, scope, digest, snapshot)
        if (!approved.ok || !(await claim(approved.value, scope.signal))) return reject('停止确认无效或已过期')
      }
      scope.signal.throwIfAborted()
      const value = await tasks.query(scope.identity, query)
      const successful = !!value && typeof value === 'object' && !('error' in value)
      return { kind: 'completed', value, successful, executed: true, mutated: successful && cancel }
    },
  }
}
