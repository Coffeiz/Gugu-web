import type { QqConnectionPorts, QqMessageEvent } from './connection.js'
import { gatewayLatency } from '../../runtime/latency.js'

type Packet = {
  type: QqMessageEvent
  data: Readonly<Record<string, unknown>>
  sequence?: number
  received: number
  key: string
  status: 'queued' | 'running' | 'done'
}

// 私聊共享绑定状态。交互和缺少群标识的报文作为顺序屏障，不能超越前面的消息。
function lane(type: QqMessageEvent, data: Packet['data']) {
  if (type === 'C2C_MESSAGE_CREATE') return 'private'
  if (type === 'INTERACTION_CREATE') return ''
  const id = data.group_openid
  return typeof id === 'string' && id.trim() ? 'group:' + id.trim() : ''
}

export function createQqDispatch(ports: QqConnectionPorts, signal: AbortSignal, commit: (seq: number) => void, fail: () => void) {
  const pending: Packet[] = []
  const active = new Map<string, Promise<void>>()
  const now = () => ports.clock?.now() ?? performance.now()

  async function handle(packet: Packet) {
    const start = now()
    try {
      if (signal.aborted) return
      await ports.onEvent(packet.type, packet.data, signal, Math.max(0, start - packet.received))
      packet.status = 'done'
      // 只推进连续成功的前缀，后完成的慢消息不能被快消息或控制帧跳过。
      while (!signal.aborted && pending[0]?.status === 'done') {
        const item = pending.shift()!
        if (item.sequence !== undefined) commit(item.sequence)
      }
    } catch (error) {
      if (!signal.aborted) {
        fail()
        ports.report?.('event-failed', error)
      }
    } finally {
      active.delete(packet.key)
      if (gatewayLatency.hasSubscribers) gatewayLatency.publish({
        platform: 'qq', stage: 'inbound', queueMs: start - packet.received,
        handlerMs: now() - start, accepted: packet.status === 'done',
      })
      pump()
    }
  }

  function pump() {
    if (signal.aborted || active.has('')) return
    for (const packet of pending) {
      if (active.size >= 4) break
      if (packet.status !== 'queued' || active.has(packet.key)) continue
      if (!packet.key && active.size) break
      packet.status = 'running'
      active.set(packet.key, Promise.resolve().then(() => handle(packet)))
      if (!packet.key) break
    }
  }

  return {
    control(sequence: number) {
      const last = pending.at(-1)
      if (last) last.sequence = sequence
      else commit(sequence)
    },
    async push(type: QqMessageEvent, data: Packet['data'], sequence?: number) {
      const received = now()
      // 限制未确认窗口，避免慢会话导致积压和重连重放范围无限增长。
      while (pending.length >= 32 && !signal.aborted) await Promise.race(active.values())
      signal.throwIfAborted()
      pending.push({ type, data, received, sequence, key: lane(type, data), status: 'queued' })
      pump()
    },
    async drain() { await Promise.allSettled(active.values()) },
  }
}
