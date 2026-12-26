import { taskViewQuery, type BackgroundShell } from '@gugu/core/agent'
import { modelChoice } from '../../byok/model-catalog.js'
import { agentChatClientMessageIdSchema, agentChatLocaleSchema, agentChatRunIdSchema } from '@gugu/core/contracts'
import { selectionSnapshotSchema } from '@gugu/core/agent'
import { Readable } from 'node:stream'
import { encodeAgentChatSse } from '@gugu/core/agent/chat-sse'
import { parseAgentCommand } from '@gugu/core/agent/commands/menu'
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import type { AgentChatEvent, AgentChatService as CoreAgentChatService } from '@gugu/core/agent'
import { z } from 'zod'
import { parseRequestInteger } from '../../../http/request.js'

const chatBody = z.object({
  message: z.string(),
  client_message_id: agentChatClientMessageIdSchema.nullish(),
  reasoning_effort: z.string().min(1).max(24).optional(),
  credential_id: modelChoice.optional(),
  locale: agentChatLocaleSchema.nullish(),
  session_id: z.number().int().safe().nullish(),
  pending_queue_id: z.string().max(64).regex(/^[A-Za-z0-9_-]+$/).nullish(),
  pending_queue_item_key: z.number().int().positive().safe().nullish(),
  pending_queue_claim_token: z.string().max(128).nullish(),
  attachments: z.array(z.string()).nullish(),
  references: z.array(z.record(z.string(), z.unknown()).refine(ref => ref.selection === undefined
    || ((ref.type === 'file' || ref.type === 'canvas_note') && selectionSnapshotSchema.safeParse(ref.selection).success),
  '选区引用无效')).max(50).nullish(),
  greeting: z.string().nullish(),
  interaction_prompt_id: z.number().int().safe().nullish(),
  interaction_token: z.string().nullish(),
  interaction_event_id: z.string().nullish(),
})

export type AgentChatInput = z.infer<typeof chatBody>
export type { AgentChatEvent } from '@gugu/core/agent'

/** Core 定义生命周期契约；HTTP route 仅提供认证后的输入适配。 */
export type AgentChatService = CoreAgentChatService<AgentChatInput> & {
  background?: BackgroundShell | undefined
  readSubagentSnapshot?(ownerId: string, sessionId: number, runId: string, childId: string): Promise<unknown>
}

export interface AgentChatRouteOptions {
  requireUser: preHandlerHookHandler
  userIdFromRequest(request: FastifyRequest): string
  service: AgentChatService
}

function requestStreamSignal(request: FastifyRequest, reply: import('fastify').FastifyReply) {
  const controller = new AbortController()
  const onRequestAborted = () => controller.abort()
  const cleanup = () => {
    request.raw.off('aborted', onRequestAborted)
    reply.raw.off('close', onResponseClose)
    reply.raw.off('finish', cleanup)
  }
  const onResponseClose = () => {
    if (!reply.raw.writableFinished) controller.abort()
    cleanup()
  }
  request.raw.once('aborted', onRequestAborted)
  reply.raw.once('close', onResponseClose)
  reply.raw.once('finish', cleanup)
  return { signal: controller.signal, cleanup }
}

async function* encodeEvents(events: AsyncIterable<AgentChatEvent>): AsyncGenerator<string> {
  try {
    for await (const event of events) yield encodeAgentChatSse(event)
  } catch {
    yield encodeAgentChatSse({ type: 'error', message: '生成失败，请稍后重试' })
    yield encodeAgentChatSse({ type: 'done' })
  }
}

export function registerAgentChatRoutes(app: FastifyInstance, options: AgentChatRouteOptions): void {
  function stream(reply: import('fastify').FastifyReply, events: AsyncIterable<AgentChatEvent>) {
    return reply.header('Cache-Control', 'no-cache').header('X-Accel-Buffering', 'no')
      .type('text/event-stream').send(Readable.from(encodeEvents(events)))
  }
  app.post('/api/v1/agent/chat', { preHandler: options.requireUser }, async (request, reply) => {
    const body = chatBody.safeParse(request.body)
    if (!body.success) return reply.code(422).send({ detail: '聊天请求无效' })
    const command = parseAgentCommand(body.data.message)
    if (command?.recognized)
      return reply.code(422).send({ detail: `当前网页聊天入口不支持 /${command.name} 命令。` })
    const origin = request.headers['x-client-id']
    const connection = requestStreamSignal(request, reply)
    try {
      const events = await options.service.start(options.userIdFromRequest(request), body.data,
        typeof origin === 'string' ? origin : undefined, connection.signal)
      return stream(reply, events)
    } catch (error) {
      connection.cleanup()
      throw error
    }
  })
  app.get<{ Params: { session_id: string }; Querystring: { run_id?: unknown } }>('/api/v1/agent/sessions/:session_id/stream', { preHandler: options.requireUser }, async (request, reply) => {
    const id = parseRequestInteger(request.params.session_id)
    const runId = agentChatRunIdSchema.optional().safeParse(request.query.run_id)
    if (id == null || !runId.success)
      return reply.code(422).send({ detail: '会话或运行 ID 无效' })
    const connection = requestStreamSignal(request, reply)
    let events: AsyncIterable<AgentChatEvent> | null
    try { events = await options.service.resume(options.userIdFromRequest(request), id, connection.signal, runId.data) }
    catch (error) { connection.cleanup(); throw error }
    if (!events) { connection.cleanup(); return reply.code(404).send({ detail: '对话不存在' }) }
    return stream(reply, events)
  })
  const background = options.service.background
  if (background) app.post<{ Params: { session_id: string } }>(
    '/api/v1/agent/sessions/:session_id/background-task', { preHandler: options.requireUser }, async (request,reply) => {
      const id = parseRequestInteger(request.params.session_id)
      const query = taskViewQuery.safeParse(request.body)
      if (!id || id < 1 || !query.success) return reply.code(422).send({detail:'后台任务参数无效'})
      const result = await background.query({ownerId:options.userIdFromRequest(request),sessionId:String(id)},query.data)
      return reply.header('Cache-Control','no-store').send(result)
    })
  const readSubagentSnapshot = options.service.readSubagentSnapshot
  if (readSubagentSnapshot) {
    app.get<{ Params: { session_id: string }; Querystring: { run_id?: unknown; child_id?: unknown } }>(
      '/api/v1/agent/sessions/:session_id/subagent-snapshot', { preHandler: options.requireUser }, async (request, reply) => {
        const id = parseRequestInteger(request.params.session_id)
        const runId = agentChatRunIdSchema.safeParse(request.query.run_id)
        const childId = request.query.child_id
        if (id == null || !Number.isSafeInteger(id) || id < 1 || !runId.success
          || typeof childId !== 'string' || !/^[0-9a-f]{8}$/u.test(childId))
          return reply.code(422).send({ detail: '子 Agent 快照参数无效' })
        const snapshot = await readSubagentSnapshot(options.userIdFromRequest(request), id, runId.data, childId)
        return reply.header('Cache-Control', 'no-store').send(snapshot)
      },
    )
  }
  app.post<{ Params: { session_id: string } }>('/api/v1/agent/sessions/:session_id/cancel', { preHandler: options.requireUser }, async (request, reply) => {
    const id = parseRequestInteger(request.params.session_id)
    if (id == null) return reply.code(422).send({ detail: '会话 ID 无效' })
    const result = await options.service.cancel(options.userIdFromRequest(request), id)
    return result ?? reply.code(404).send({ detail: '会话不存在' })
  })
  app.post<{ Params: { session_id: string } }>('/api/v1/agent/sessions/:session_id/retry-reconstruction', { preHandler: options.requireUser }, async (request, reply) => {
    const id = parseRequestInteger(request.params.session_id)
    if (id == null) return reply.code(422).send({ detail: '会话 ID 无效' })
    if (!options.service.retryReconstruction) return reply.code(503).send({ detail: '运行恢复服务不可用' })
    const result = await options.service.retryReconstruction(options.userIdFromRequest(request), id)
    return result ?? reply.code(404).send({ detail: '对话不存在' })
  })
}
