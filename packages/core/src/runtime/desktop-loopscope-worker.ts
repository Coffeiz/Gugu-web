import { parentPort, workerData } from 'node:worker_threads'
import { createLoopScopeTrace } from '@gugu/loopscope'
import { createNodeProviderTransport } from '@gugu/model-gateway/providers/transport/node'
import type { AgentObservation } from '../agent/observation.js'

type SessionMetadata = { title?: string; imPlatform?: string }
export type LoopScopeWorkerMessage =
  | { kind: 'record'; id: number; event: AgentObservation }
  | { kind: 'metadata'; id: number; value?: SessionMetadata }
  | { kind: 'close' }
export type LoopScopeWorkerReply =
  | { kind: 'recorded'; id: number }
  | { kind: 'metadata'; id: number; sessionId: string }

const port = parentPort!
const transport = createNodeProviderTransport({
  allowLocal: true, trustEnvironment: false, connectTimeoutMs: 5000, writeTimeoutMs: 10_000,
})
const metadata = new Map<number, (value?: SessionMetadata) => void>()
let sequence = 0
function reply(message: LoopScopeWorkerReply) { port.postMessage(message) }
const trace = createLoopScopeTrace({
  endpoint: (workerData as { endpoint: string }).endpoint,
  source: 'desktop',
  transport,
  resolveSessionMetadata(sessionId) {
    const id = ++sequence
    return new Promise<SessionMetadata | undefined>(resolve => {
      metadata.set(id, resolve)
      reply({ kind: 'metadata', id, sessionId })
    })
  },
})

port.on('message', (message: LoopScopeWorkerMessage) => {
  switch (message.kind) {
    case 'record':
      try { trace.record(message.event) }
      catch { /* 单条采集失败不影响后续观测。 */ }
      finally { reply({ kind: 'recorded', id: message.id }) }
      break
    case 'metadata': {
      const resolve = metadata.get(message.id)
      metadata.delete(message.id)
      resolve?.(message.value)
      break
    }
    case 'close':
      void trace.close().finally(async () => {
        await transport.close()
        port.close()
      })
      break
  }
})
