import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import type { RunCheckpoint, RunIdentity } from '../models.js'

type EncodedCheckpoint = { nonce: Uint8Array; payload: Uint8Array }
export type EncodedCheckpointContext = EncodedCheckpoint & { version: number }
type Operation =
  | { kind: 'encrypt'; checkpoint: RunCheckpoint<unknown>; split?: boolean }
  | { kind: 'encryptContext'; identity: RunIdentity; version: number; context: unknown }
  | ({ kind: 'decrypt'; identity: RunIdentity; version: number; context?: EncodedCheckpointContext; split?: boolean } & EncodedCheckpoint)
type Result = EncodedCheckpoint | RunCheckpoint<unknown>

let worker: Worker | undefined
let sequence = 0
const pending = new Map<number, { resolve(value: Result): void; reject(error: Error): void }>()

function getWorker() {
  if (worker) return worker
  // 使用已发布的 Core codec，桌面普通制品和打包后的 Worker 共用同一密文协议。
  const codec = pathToFileURL(createRequire(import.meta.url).resolve('@gugu/core/agent/run/codec')).href
  const script = `
    import { parentPort } from 'node:worker_threads'
    import { createAgentRunCodec } from ${JSON.stringify(codec)}
    parentPort.on('message', ({ id, secret, operation }) => {
      try {
        const codec = createAgentRunCodec(secret)
        if (operation.kind === 'decrypt') {
          const { identity, version, nonce, payload, context } = operation
          const { sqliteContextVersion, checkpointContextVersion, ...result } = codec.decryptCheckpoint(identity, version, nonce, payload, operation.split)
          const reference = checkpointContextVersion ?? sqliteContextVersion
          if (reference !== undefined) {
            if (!context || reference !== context.version || result.context !== null)
              throw new Error('检查点上下文版本不一致')
            result.context = codec.decryptCheckpointContext(identity, context.version, context.nonce, context.payload)
            if (result.context === null) throw new Error('检查点上下文为空')
          } else if (context) throw new Error('检查点缺少上下文引用')
          parentPort.postMessage({ id, result })
        } else {
          const { nonce, payload: source } = operation.kind === 'encrypt'
            ? codec.encryptCheckpoint(operation.checkpoint, operation.split)
            : codec.encryptCheckpointContext(operation.identity, operation.version, operation.context)
          const payload = source.byteOffset === 0 && source.byteLength === source.buffer.byteLength
            ? source : new Uint8Array(source)
          parentPort.postMessage({ id, result: { nonce, payload } }, [payload.buffer])
        }
      } catch { parentPort.postMessage({ id }) }
    })
  `
  const next = new Worker(new URL('data:text/javascript,' + encodeURIComponent(script)), { execArgv: [] })
  worker = next
  function fail() {
    if (worker !== next) return
    worker = undefined
    for (const request of pending.values()) request.reject(new Error('Agent 检查点后台处理已中断'))
    pending.clear()
  }
  next.on('error', fail)
  next.on('exit', fail)
  next.on('message', ({ id, result }: { id: number; result?: Result }) => {
    const request = pending.get(id)
    if (!request) return
    pending.delete(id)
    if (!pending.size) next.unref()
    if (result) request.resolve(result)
    else request.reject(new Error('Agent 检查点无法安全处理'))
  })
  next.unref()
  return next
}

/** 检查点的大块编解码在后台 Worker 执行，事务仍由宿主提交。 */
export function createBackgroundCheckpointCodec(secret: string) {
  async function run<T extends Result>(operation: Operation): Promise<T> {
    const target = getWorker()
    const id = ++sequence
    return new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve: result => resolve(result as T), reject })
      target.ref()
      try { target.postMessage({ id, secret, operation }) }
      catch (error) {
        pending.delete(id)
        if (!pending.size) target.unref()
        reject(error)
      }
    })
  }
  return {
    async encrypt<C>(checkpoint: RunCheckpoint<C>, split?: boolean) {
      const { nonce, payload } = await run<EncodedCheckpoint>({ kind: 'encrypt', checkpoint, split })
      return {
        nonce: Buffer.from(nonce.buffer, nonce.byteOffset, nonce.byteLength),
        payload: Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength),
      }
    },
    async encryptContext(identity: RunIdentity, version: number, context: unknown) {
      const result = await run<EncodedCheckpoint>({ kind: 'encryptContext', identity, version, context })
      return { ...result, version }
    },
    decrypt<C>(identity: RunIdentity, version: number, nonce: Uint8Array, payload: Uint8Array, context?: EncodedCheckpointContext, split?: boolean) {
      return run<RunCheckpoint<C>>({ kind: 'decrypt', identity, version, nonce, payload, context, split })
    },
  }
}
