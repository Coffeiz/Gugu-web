// 在两个版本构建 Core 和 Gateway 后分别运行。仅使用合成事件与本地 CONNECT 服务。
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import type { AddressInfo } from 'node:net'
import { createQqConnection } from '../dist/platforms/qq/connection.js'
import type { QqConnectionPorts, QqMessageEvent } from '../dist/platforms/qq/connection.js'
import { createNodeProviderTransport } from '@gugu/core/providers/node'

async function inbound() {
  const done = Promise.withResolvers<void>()
  const closed = Promise.withResolvers<void>()
  let start = 0
  let elapsed = 0
  const ports: QqConnectionPorts = {
    async getAccessToken() { return 'synthetic' },
    async getGateway() { return 'wss://gateway.example' },
    async openSocket() {
      return {
        packets: (async function* () {
          start = performance.now()
          for (const group of ['slow', 'fast']) {
            yield { op: 0, t: 'GROUP_MESSAGE_CREATE', d: { group_openid: group } }
          }
          await closed.promise
        })(),
        async send() {},
        async close() { closed.resolve() },
      }
    },
    async onEvent(_type: QqMessageEvent, data: Readonly<Record<string, unknown>>) {
      if (data.group_openid === 'slow') await delay(150)
      else elapsed = performance.now() - start
      if (data.group_openid === 'fast') done.resolve()
    },
  }
  const connection = createQqConnection(ports)
  await done.promise
  await connection.stop()
  return elapsed
}

const peer = createServer((_, response) => response.end('ok'))
const proxy = createServer()
let connects = 0
proxy.on('connect', (_, socket) => {
  connects++
  setTimeout(() => {
    socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
    peer.emit('connection', socket)
    socket.resume()
  }, 60)
})
proxy.listen(0, '127.0.0.1')
await once(proxy, 'listening')
const transport = createNodeProviderTransport({
  trustEnvironment: false, allowLocal: true,
  resolve: async () => [{ address: '127.0.0.1', family: 4 }],
  proxy: { http: { url: 'http://proxy.example:' + (proxy.address() as AddressInfo).port } },
})
try {
  const queue: number[] = [], api: number[] = []
  for (let i = 0; i < 10; i++) {
    queue.push(await inbound())
    const start = performance.now()
    const response = await transport.request({
      url: 'http://api.example/', timeoutMs: 1500, method: 'GET', headers: {}, allowLocal: true, reuseProxyTunnel: true,
    }, new AbortController().signal)
    for await (const _ of response.body) { /* 消费完整响应 */ }
    await response.cancel()
    api.push(performance.now() - start)
  }
  const median = (values: number[]) => {
    values.sort((a, b) => a - b)
    return ((values[4]! + values[5]!) / 2).toFixed(2)
  }
  console.log({ queueMedianMs: median(queue), apiMedianMs: median(api), connects })
} finally {
  await transport.close()
  peer.closeAllConnections()
  proxy.close()
}
