import { Agent } from 'node:https'
import type { Duplex } from 'node:stream'
import type { Socket } from 'node:net'

/** 为只接受 HTTPS Agent 的 SDK 接入已完成 CONNECT 与 TLS 的受控代理隧道。 */
export function createProxyTunnelAgent(openTunnel: () => Promise<Socket>): Agent {
  const agent = new Agent({ keepAlive: false, maxSockets: 1, maxFreeSockets: 0 })
  agent.createConnection = (_options, callback) => {
    void openTunnel().then(socket => callback?.(null, socket as Duplex), () => callback?.(new Error('代理连接失败'), undefined as never))
    return undefined as never
  }
  return agent
}
