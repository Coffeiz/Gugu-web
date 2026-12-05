import { Agent } from 'node:https'
import type { LookupFunction } from 'node:net'
import type { Duplex } from 'node:stream'
import { openProxyTunnel, resolvePinnedTarget, type AddressResolver, type ProxyEndpoint, type ResolvedAddress } from '@gugu/core/providers/node'

/** 官方SDK只支持HTTPS Agent注入；每个Bot独立实例，不把会话ticket写入日志。 */
export function createFeishuWsNetwork(options: {
  /** Host确认本连接可使用直连；配置代理解析器时按系统代理建立受控隧道。 */
  allowDirect: true
  resolve?: AddressResolver
  resolveProxy?: (url: URL, signal: AbortSignal) => Promise<ProxyEndpoint | undefined>
}) {
  if (options.allowDirect !== true) throw new Error('飞书长连接网络策略未配置')
  const targets = new Map<string, { target: ResolvedAddress; proxy?: ProxyEndpoint }>()
  const lifetime = new AbortController()
  let closed = false
  const lookup: LookupFunction = (hostname, lookupOptions, callback) => {
    const route = targets.get(hostname.toLowerCase())
    if (closed || !route) { callback(new Error('飞书长连接目标未经校验'), '', 4); return }
    if (lookupOptions.all) callback(null, [{ address: route.target.address, family: route.target.family }])
    else callback(null, route.target.address, route.target.family)
  }
  const agent = new Agent({ lookup, keepAlive: false, maxSockets: 1, timeout: 30_000 })
  const directCreateConnection = agent.createConnection.bind(agent)
  agent.createConnection = (requestOptions, callback) => {
    const hostname = String(requestOptions.servername ?? requestOptions.host ?? '').toLowerCase()
    const route = targets.get(hostname)
    if (route?.proxy) {
      const destination = new URL(`https://${hostname}`)
      void openProxyTunnel(route.proxy, route.target, destination, lifetime.signal, { useHostname: true })
        .then(socket => callback?.(null, socket as Duplex), () => callback?.(new Error('飞书代理连接失败'), undefined as never))
      return undefined as never
    }
    return directCreateConnection(requestOptions, callback)
  }
  return {
    agent,
    async validateEndpoint(value: string, signal: AbortSignal): Promise<void> {
      try {
        if (closed || /[\x00-\x20\x7f\\]/.test(value)) throw new Error()
        const url = new URL(value)
        if (url.protocol !== 'wss:' || url.hostname !== 'msg-frontier.feishu.cn' || url.port
          || url.username || url.password || url.hash || url.pathname !== '/ws/v2') throw new Error()
        url.protocol = 'https:'
        const proxy = await options.resolveProxy?.(new URL(url.origin), signal)
        const pinned = await resolvePinnedTarget(url.href, { resolve: options.resolve, signal, proxyResolved: !!proxy })
        if (closed) throw new Error()
        targets.set(pinned.url.hostname, { target: pinned.target, ...(proxy ? { proxy } : {}) })
      } catch { throw new Error('飞书长连接目标校验失败') }
    },
    async close(): Promise<void> { if (closed) return; closed = true; lifetime.abort(); targets.clear(); agent.destroy() },
  }
}
