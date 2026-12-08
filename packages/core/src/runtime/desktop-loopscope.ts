import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import { defaultLoopScopeEndpoint, loopScopeTraceEnabled } from '@gugu/loopscope'
import { sql, type Kysely } from 'kysely'
import type { Database } from '../data/schema.js'
import type { AgentObservation, AgentObservationPort } from '../agent/observation.js'
import type { LoopScopeWorkerMessage, LoopScopeWorkerReply } from './desktop-loopscope-worker.js'

// 字节预算限制大正文积压，事件数限制大量小消息的跨线程排队。
const MAX_PENDING_BYTES = 192 * 1024 * 1024
const MAX_EVENT_BYTES = 60 * 1024 * 1024
const MAX_PENDING_EVENTS = 128
const TERMINAL_RESERVE_BYTES = 4 * 1024 * 1024
const TERMINAL_RESERVE_EVENTS = 12

// 估算跨线程复制成本，避免为了背压在数据线程上先编码一遍正文。
function observationWeight(value: unknown, limit: number): number {
  let remaining = limit
  function visit(item: unknown, depth: number) {
    remaining -= 64
    if (remaining < 0) return
    if (typeof item === 'string') remaining -= Buffer.byteLength(item)
    else if (item && typeof item === 'object') {
      if (depth >= 64) { remaining = -1; return }
      for (const key in item) {
        if (!Object.hasOwn(item, key)) continue
        remaining -= Buffer.byteLength(key)
        visit((item as Record<string, unknown>)[key], depth + 1)
        if (remaining < 0) return
      }
    }
  }
  visit(value, 0)
  return limit - remaining
}

export function createDesktopLoopScope(env: Readonly<NodeJS.ProcessEnv>, db: Kysely<Database>, ownerId: string) {
  if (!loopScopeTraceEnabled(env.LOOPSCOPE_ENABLED)) return undefined

  const endpoint = env.LOOPSCOPE_ENDPOINT?.trim() || defaultLoopScopeEndpoint
  try {
    if (!['http:', 'https:'].includes(new URL(endpoint).protocol)) return undefined
  } catch { return undefined }
  let worker: Worker
  try {
    worker = new Worker(createRequire(import.meta.url).resolve('@gugu/core/desktop/loopscope-worker'), {
      workerData: { endpoint }, execArgv: [],
    })
  } catch {
    return undefined
  }
  let stopped = false
  let closing: Promise<void> | undefined
  let sequence = 0
  let pendingBytes = 0
  const pending = new Map<number, number>()
  const droppedRuns = new Set<string>()
  let resolveExit: () => void
  const exited = new Promise<void>(resolve => { resolveExit = resolve })
  worker.on('exit', () => {
    stopped = true
    pending.clear()
    pendingBytes = 0
    resolveExit()
  })
  worker.on('error', () => { stopped = true })

  async function readMetadata(sessionId: string) {
    const id = Number(sessionId)
    if (!Number.isSafeInteger(id) || id <= 0 || String(id) !== sessionId) return undefined
    const owner = ownerId.replaceAll('-', '')
    const { rows: [session] } = await sql<{ title: string | null; platform: string | null }>`
      SELECT s.title, im.platform FROM conversation_sessions s
      LEFT JOIN desktop_im_sessions im ON im.session_id = s.id AND im.owner_id = s.user_id
      WHERE s.id = ${id} AND s.user_id = ${owner}
    `.execute(db)
    if (!session) return undefined
    const platform = session.platform
    return { title: session.title?.trim() || undefined,
      imPlatform: platform && ['feishu', 'qq', 'wechat', 'telegram'].includes(platform) ? platform : undefined }
  }
  function post(message: LoopScopeWorkerMessage) {
    if (stopped) return false
    try { worker.postMessage(message); return true }
    catch { return false }
  }
  worker.on('message', (message: LoopScopeWorkerReply) => {
    if (message.kind === 'metadata') {
      void readMetadata(message.sessionId).catch(() => undefined).then(value => {
        post({ kind: 'metadata', id: message.id, value })
      })
      return
    }
    const size = pending.get(message.id)
    if (size === undefined) return
    pending.delete(message.id)
    pendingBytes -= size
  })
  worker.unref()

  function record(event: AgentObservation) {
    if (stopped || closing) return
    const run = event.identity.runId
    function dropped() {
      if (droppedRuns.size < MAX_PENDING_EVENTS) droppedRuns.add(run)
    }
    const terminal = event.kind === 'run' && event.name === 'finished'
    const eventLimit = MAX_PENDING_EVENTS - (terminal ? 0 : TERMINAL_RESERVE_EVENTS)
    const bytesLeft = MAX_PENDING_BYTES - pendingBytes - (terminal ? 0 : TERMINAL_RESERVE_BYTES)
    if (pending.size >= eventLimit || bytesLeft <= 0) { dropped(); return }
    const observed = droppedRuns.has(run)
      ? { ...event, attributes: { ...event.attributes, observation_queue_dropped: true } }
      : event
    const budget = Math.min(bytesLeft, MAX_EVENT_BYTES)
    const size = observationWeight(observed, budget)
    if (size > budget) { dropped(); return }
    const id = ++sequence
    if (post({ kind: 'record', id, event: observed })) {
      pending.set(id, size)
      pendingBytes += size
      droppedRuns.delete(run)
    } else dropped()
  }
  const observation: AgentObservationPort = { record }
  return {
    observation,
    close() {
      if (closing) return closing
      closing = (async () => {
        worker.ref()
        if (!post({ kind: 'close' })) { await worker.terminate(); return }
        const timer = setTimeout(() => { void worker.terminate() }, 2500)
        try { await exited }
        finally { clearTimeout(timer) }
      })()
      return closing
    },
  }
}
