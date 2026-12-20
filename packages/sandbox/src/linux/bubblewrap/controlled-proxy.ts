import { lookup } from 'node:dns/promises'
import { once } from 'node:events'
import { createServer, request, type IncomingHttpHeaders } from 'node:http'
import { request as secureRequest } from 'node:https'
import { connect, isIP, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { connect as tlsConnect } from 'node:tls'
import { normalizeSandboxProxyUrl } from '../../proxy.js'
import { isLocalHostname, isPublicAddress } from '../../public-address.js'

export const builtinProxy = 'builtin'
const denied = new Error('禁止访问此目标')
const resolve = async (name: string) => (await lookup(name, { all: true })).map(item => item.address)
const canonical = (ip: string) => isIP(ip) === 6 ? new URL('http://[' + ip + ']').hostname : ip

async function destination(raw: string, tunnel: boolean, dns: typeof resolve) {
  if (/[\\#\s]/.test(raw) || (tunnel && raw.includes('@')) || (tunnel ? !/^(\[[\da-f:]+\]|[^:/?]+):443$/i.test(raw) : !/^http:\/\/[^/]/i.test(raw))) throw denied
  let url: URL
  try { url = new URL(tunnel ? 'https://' + raw : raw) } catch { throw denied }
  if (url.port || url.username || url.password) throw denied
  const host = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  if (!isIP(host) && (isLocalHostname(host) || host.includes('..') || host.endsWith('.'))) throw denied
  const ips = isIP(host) ? [host] : await dns(host)
  const local = new Set(Object.values(networkInterfaces()).flatMap(list => list?.map(item => canonical(item.address)) ?? []))
  if (!ips.length || ips.some(ip => !isPublicAddress(ip) || local.has(canonical(ip))
    || ip === '168.63.129.16' || ip.startsWith('192.88.99.'))) throw denied
  return { url, ip: ips.find(ip => isIP(ip) === 4) ?? ips[0]!, port: tunnel ? 443 : 80 }
}

// 上游只接收已核验的数字地址，不交给它再次解析域名。
async function dial(proxy: URL | undefined, ip: string, port: number, signal: AbortSignal): Promise<Socket> {
  signal.throwIfAborted()
  if (!proxy) {
    const socket = connect({ host: ip, port })
    try { await once(socket, 'connect', { signal }) } catch (error) { socket.destroy(); throw error }
    return socket
  }
  const path = canonical(ip) + ':' + port
  const secure = proxy.protocol === 'https:'
  const req = (secure ? secureRequest : request)({
    host: '127.0.0.1', port: Number(proxy.port || (secure ? 443 : 80)), agent: false,
    servername: proxy.hostname === 'localhost' ? 'localhost' : '', method: 'CONNECT', path, headers: { host: path }, signal,
  })
  const connected = once(req, 'connect')
  req.end()
  const [response, socket, head] = await connected
  socket.on('error', () => socket.destroy())
  if (response.statusCode !== 200 || head.length) {
    socket.destroy()
    throw new Error('上游连接失败')
  }
  return socket
}

function upstream(value: string) {
  if (value === builtinProxy) return undefined
  const normalized = normalizeSandboxProxyUrl(value)
  if (!normalized) throw denied
  return new URL(normalized)
}

async function open(value: URL | undefined, raw: string, tunnel: boolean, client: AbortSignal, dns: typeof resolve) {
  const timeout = AbortSignal.timeout(10_000)
  const signal = AbortSignal.any([client, timeout])
  const target = await Promise.race([
    destination(raw, tunnel, dns),
    once(signal, 'abort').then(() => { throw signal.reason }),
  ])
  const socket = await dial(value, target.ip, target.port, signal)
  return { socket, url: target.url }
}

export async function testProxyConnection(value: string) {
  const signal = AbortSignal.timeout(12_000)
  const { socket } = await open(upstream(value), 'example.com:443', true, signal, resolve)
  try {
    const tls = tlsConnect({ socket, servername: 'example.com', rejectUnauthorized: true })
    await once(tls, 'secureConnect', { signal })
  } finally { socket.destroy() }
}

function clean(headers: IncomingHttpHeaders) {
  const result = { ...headers }
  for (const name of ['connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'proxy-authenticate',
    'transfer-encoding', 'upgrade', 'te', 'trailer', ...(headers.connection ?? '').toLowerCase().split(',')])
    delete result[name.trim()]
  return result
}

export function controlledProxy(value: string, dns = resolve) {
  const proxy = upstream(value)
  const server = createServer({ maxHeaderSize: 16384, headersTimeout: 10_000, requestTimeout: 60_000 })
  const used = new WeakSet<Socket>()
  server.maxRequestsPerSocket = 1
  server.setTimeout(60_000, socket => socket.destroy())
  server.on('upgrade', (_, client) => client.destroy())
  server.on('connect', (req, client, head) => {
    void relay(req.socket, req.url ?? '', true, socket => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length) socket.write(head)
      client.pipe(socket).pipe(client)
    })
  })
  server.on('request', (req, res) => {
    req.on('error', () => res.destroy())
    res.on('error', () => req.destroy())
    res.shouldKeepAlive = false
    void relay(req.socket, req.url ?? '', false, (socket, url) => {
      const outbound = request({
        hostname: socket.remoteAddress, method: req.method, path: url.pathname + url.search,
        headers: { ...clean(req.headers), host: url.host, connection: 'close' },
        createConnection: () => socket,
      }, response => {
        res.writeHead(response.statusCode!, clean(response.headers))
        response.on('error', () => res.destroy()).pipe(res)
      })
      outbound.on('error', () => res.destroy())
      req.pipe(outbound)
    })
  })
  return server

  async function relay(client: Socket, raw: string, tunnel: boolean, start: (socket: Socket, url: URL) => void) {
    if (used.has(client)) { client.destroy(); return }
    used.add(client)
    const controller = new AbortController()
    const timer = setTimeout(() => client.destroy(), 11_000)
    client.once('close', () => controller.abort())
    client.on('error', () => client.destroy())
    try {
      const { socket, url } = await open(proxy, raw, tunnel, controller.signal, dns)
      if (client.destroyed) { socket.destroy(); return }
      client.once('close', () => socket.destroy())
      socket.on('error', () => client.destroy())
      socket.setTimeout(60_000, () => socket.destroy())
      if (tunnel) socket.once('close', () => client.end())
      start(socket, url)
    } catch (error) {
      client.end('HTTP/1.1 ' + (error === denied ? '403 Forbidden' : '502 Bad Gateway') + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
    } finally { clearTimeout(timer) }
  }
}
