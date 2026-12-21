import type { Pool } from 'pg'
import { withPostgresTransaction } from '@gugu/database/postgres/transaction'
import { recordAgentUsage, type AgentUsageConfig } from '../agent/run/usage.js'
import { anthropicUsage, normalizeOllamaUsage, normalizeOpenaiUsage, type ProviderProtocol } from '@gugu/core/providers'
import type { Usage } from '@gugu/core/agent'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

/** 只读取上游用量字段，忽略客户端提交的用量。 */
export function createDesktopPlatformUsage(protocol: ProviderProtocol, mediaType: string) {
  let usage: Usage | undefined
  let pending = ''
  let event: string[] = []
  let eventSize = 0
  let overflow = false
  const decoder = new TextDecoder()
  function consume(line: string) {
    if (!line || line === '[DONE]') return
    let object: Record<string, unknown>
    try { object = record(JSON.parse(line)) } catch { return }
    if (protocol === 'ollama') {
      if (typeof object.prompt_eval_count === 'number' || typeof object.eval_count === 'number') usage = normalizeOllamaUsage(object)
    } else if (protocol === 'anthropic') {
      const value = record(object.message).usage ?? object.usage
      if (value) usage = anthropicUsage(value, usage)
    } else {
      const value = record(object.response).usage ?? object.usage
      if (value) usage = normalizeOpenaiUsage(value)
    }
  }
  function parseLines() {
    let end: number
    while ((end = pending.indexOf('\n')) >= 0) {
      const line = pending.slice(0, end).replace(/\r$/, '')
      pending = pending.slice(end + 1)
      if (mediaType === 'text/event-stream') {
        if (!line) {
          if (!overflow) consume(event.join('\n'))
          event = []
          eventSize = 0
          overflow = false
        } else if (line.startsWith('data:') && !overflow) {
          event.push(line.slice(5).replace(/^ /, ''))
          eventSize += line.length
          if (eventSize > 4 * 1024 * 1024) { overflow = true; event = [] }
        }
      } else consume(line)
    }
  }
  return {
    push(chunk: Uint8Array) {
      pending += decoder.decode(chunk, { stream: true })
      if (mediaType !== 'application/json') parseLines()
      if (pending.length > 4 * 1024 * 1024) { pending = ''; overflow = true }
    },
    finish() {
      pending += decoder.decode()
      if (mediaType === 'application/json') {
        if (!overflow) consume(pending)
      } else {
        if (pending) { pending += '\n'; parseLines() }
        if (mediaType === 'text/event-stream' && !overflow) consume(event.join('\n'))
      }
      return usage
    },
  }
}

/** 响应结束后才获取连接，历史用量不参与请求决策。 */
export async function recordDesktopPlatformUsage(
  pool: Pick<Pool, 'connect'>, ownerId: string, config: Pick<AgentUsageConfig, 'model' | 'provider'>,
  usage: Usage, estimated = false,
) {
  await withPostgresTransaction(pool, client => recordAgentUsage(
    client, { ownerId, sessionId: '', runId: '' }, usage, { ...config, isByok: false },
    [], [], estimated ? 'desktop_estimated' : 'desktop',
  ))
}
