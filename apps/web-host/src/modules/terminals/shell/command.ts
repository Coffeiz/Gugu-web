import { runWhileAuthorized } from '@gugu/sandbox/linux/authorization'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import { z } from 'zod'
import { type TerminalCommandInput, createTerminalCommandService, type TerminalCommandPorts } from '@gugu/core/terminals/command'
import type { TerminalEventItem } from '@gugu/core/terminals/events'
import type { TerminalListItem } from '@gugu/core/terminals/list'
import { writeRequestMetadata } from '../../../http/request.js'
import { randomBytes } from 'node:crypto'
import type { Kysely } from 'kysely'
import { createTerminalEventAppender } from '@gugu/core/terminals/append'
import type { RedisEventPublisher } from '../../../adapters/cache/redis-events.js'
import { evaluateSandboxShell, type ShellPolicyFacts } from '@gugu/core/agent'

const body = z.object({
  command: z.string().min(1).max(12000), cwd: z.string().max(1000).default('.'),
  timeout: z.number().min(0.1).max(1800).default(30), maxOutputChars: z.number().int().min(1).max(120000).default(12000),
  network: z.enum(['none', 'egress']).optional(), confirm: z.boolean().default(false), confirmCode: z.string().nullable().optional(),
})

export interface TerminalCommandRouteOptions {
  defaultNetwork?(): Promise<'none' | 'egress'>
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
  start(owner: string, terminal: string, input: TerminalCommandInput, origin?: string): Promise<{ terminal: TerminalListItem; requestId: string; event: TerminalEventItem }>
  cancel(owner: string, terminal: string, requestId: string): Promise<{ cancelled: boolean; requestId?: string }>
}

export function registerTerminalCommandRoutes(app: FastifyInstance, options: TerminalCommandRouteOptions) {
  app.post<{ Params: { terminal_id: string }; Body: unknown }>('/api/v1/terminals/:terminal_id/input', { preHandler: options.requireUser }, async request => {
    const parsed = body.safeParse(request.body)
    if (!parsed.success) throw Object.assign(new Error('请求参数无效'), { statusCode: 422 })
    const { confirm: _untrustedConfirm, confirmCode, ...input } = parsed.data
    // 省略时采用管理员当前策略，显式 none 仍然断网。执行前还会重新核对授权。
    const network = input.network ?? await options.defaultNetwork?.() ?? 'none'
    return options.start(options.ownerIdFromRequest(request), request.params.terminal_id,
      { ...input, network, ...(confirmCode ? { confirmCode } : {}) }, writeRequestMetadata(request).clientId ?? undefined)
  })
  app.post<{ Params: { terminal_id: string; request_id: string } }>('/api/v1/terminals/:terminal_id/cancel/:request_id', { preHandler: options.requireUser }, request =>
    options.cancel(options.ownerIdFromRequest(request), request.params.terminal_id, request.params.request_id))
}

/** 终端状态与事件提交后通知；执行端与逐次授权由同一 Host 显式提供。 */
export function createHostTerminalCommandService<DB>(options: {
  db: Kysely<DB>
  publisher: Pick<RedisEventPublisher, 'publishResourceChanged'>
  authorize(owner: string, terminal: string): Promise<void>
  read(owner: string, terminal: string): Promise<TerminalListItem>
  execute(owner: string, terminal: string, requestId: string, input: TerminalCommandInput, signal: AbortSignal): Promise<{ stdout: string; stderr: string; exitCode: number | null; ok: boolean }>
  diagnose(error?: unknown): void
  lease?: TerminalCommandPorts['lease']
}) {
  const append = createTerminalEventAppender(options.db, 'postgres', () => new Date(), true)
  const service = createTerminalCommandService({
    authorize: options.authorize, append, execute: options.execute, nextId: () => randomBytes(16).toString('hex'), diagnose: options.diagnose, lease: options.lease,
    async publish(owner, terminal, event, origin) {
      const { terminalSnapshot, ...payloadEvent } = event
      if (!terminalSnapshot) throw new Error('终端快照不存在')
      await options.publisher.publishResourceChanged({ ownerId: owner, resource: 'terminals', operation: 'append', entityId: terminal, origin,
        payload: { terminal_id: terminal, event: payloadEvent, terminal: terminalSnapshot } })
    },
  })
  return {
    async start(owner: string, terminal: string, input: TerminalCommandInput, origin?: string) {
      // 读取失败必须发生在 running 事件提交前，避免已启动命令却向客户端返回失败。
      await options.read(owner, terminal)
      const result = await service.start(owner, terminal, input, origin)
      const { terminalSnapshot, ...event } = result.event
      if (!terminalSnapshot) throw new Error('终端快照不存在')
      return { terminal: terminalSnapshot, requestId: result.requestId, event }
    },
    cancel: service.cancel,
    close: service.close,
  }
}

interface ShellSnapshot { facts: ShellPolicyFacts; sessionId: number | null; workspaceId: number | null; workspaceTarget?: string; networkProfile?: 'none' | 'egress'; egressProxyUrl?: string; egressProxyError?: string }

interface ShellExecutionPorts {
  read(owner: string, terminal: string): Promise<ShellSnapshot | null>
  redeem(owner: string, code: string): Promise<boolean>
  confirm(owner: string, input: { command: string; sessionId: number | null; workspaceId: number | null; cwd: string }): Promise<{ allowed: boolean; error?: string }>
  isCancelled?(owner: string, terminal: string, id: string): Promise<boolean>
  run(owner: string, terminal: string, id: string, input: TerminalCommandInput, snapshot: ShellSnapshot, confirmed: boolean, signal: AbortSignal): Promise<{ stdout: string; stderr: string; exitCode: number | null; ok: boolean }>
}

/** 授权和确认在执行前重新读取；运行期间定期复核并中止权限已变化的进程。 */
export function createTerminalShellExecution(ports: ShellExecutionPorts, intervalMs = 1000) {
  return async (owner: string, terminal: string, id: string, input: TerminalCommandInput, signal: AbortSignal) => {
    const failure = (stderr: string) => ({ stdout: '', stderr, exitCode: null, ok: false })
    if (ports.isCancelled && await ports.isCancelled(owner, terminal, id)) return failure('命令已取消')
    if (input.confirmCode && !await ports.redeem(owner, input.confirmCode)) return failure('确认码无效或已过期，请重新执行命令。')
    const snapshot = await ports.read(owner, terminal)
    if (!snapshot) return failure('终端不存在')
    const decision = evaluateSandboxShell(input.command, snapshot.facts)
    if (!decision.allowed) return failure(decision.reason)
    if (snapshot.networkProfile === 'egress' && (!snapshot.egressProxyUrl || snapshot.egressProxyError)) return failure(snapshot.egressProxyError || '后台 egress 尚未配置 Bubblewrap 回环代理，当前沙盒保持断网')
    if (input.network === 'egress' && snapshot.networkProfile !== 'egress') return failure('受控 egress 尚未配置，当前沙盒保持断网')
    if (decision.needsConfirmation) {
      const confirmation = await ports.confirm(owner, { command: input.command, sessionId: snapshot.sessionId, workspaceId: snapshot.workspaceId, cwd: input.cwd })
      if (!confirmation.allowed) return failure(confirmation.error || '确认服务暂不可用')
    }
    const stillAuthorized = (current: ShellSnapshot | null) => {
      const now = current && evaluateSandboxShell(input.command, current.facts)
      return !!current && !!now?.allowed && current.sessionId === snapshot.sessionId
        && current.workspaceId === snapshot.workspaceId && current.workspaceTarget === snapshot.workspaceTarget
        && current.networkProfile === snapshot.networkProfile && current.egressProxyUrl === snapshot.egressProxyUrl
        && current.egressProxyError === snapshot.egressProxyError && now.fullUserSandboxWrite === decision.fullUserSandboxWrite
    }
    if (!stillAuthorized(await ports.read(owner, terminal))) return failure('Shell 权限已变更，命令已中止')
    if (ports.isCancelled && await ports.isCancelled(owner, terminal, id)) return failure('命令已取消')
    let cancelled = false
    const check = async () => {
      const [current, requested] = await Promise.all([ports.read(owner, terminal), ports.isCancelled?.(owner, terminal, id)])
      cancelled = !!requested
      return !cancelled && stillAuthorized(current)
    }
    try {
      const execution = await runWhileAuthorized(check, live =>
        ports.run(owner, terminal, id, input, snapshot, decision.needsConfirmation, live), signal, intervalMs)
      return execution.authorized ? execution.value : failure(cancelled ? '命令已取消' : 'Shell 权限已变更，命令已中止')
    } catch (error) {
      if (signal.aborted) return failure('命令已取消')
      throw error
    }
  }
}
