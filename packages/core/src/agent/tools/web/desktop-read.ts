import { isIP } from 'node:net'
import type { RunIdentity } from '../../models.js'
import { ProviderError } from '@gugu/model-gateway/providers/errors'
import { createNodeProviderTransport } from '@gugu/model-gateway/providers/transport/node'
import { createAgentHttpGetPort } from './http-get.js'
import { createAgentWebEgress } from './streamed-http-get.js'
import type { HttpGetPort, WebDownloadPort } from './tools.js'

// 仅接受显式本机或局域网地址。域名仍由公网传输校验，避免 DNS 重绑定。
export function desktopReadAddress(url: URL): string | undefined {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host === 'localhost.') return '127.0.0.1'
  if (host === '::1') return host
  if (isIP(host) !== 4) return
  if (/^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host)) return host
}

export function desktopReadPorts(publicReads: ReturnType<typeof createAgentWebEgress>,
  authorize: (identity: RunIdentity, signal: AbortSignal) => Promise<boolean>) {
  async function select(raw: string, signal: AbortSignal, useProxy?: boolean, identity?: RunIdentity) {
    const address = desktopReadAddress(new URL(raw))
    if (!address) return publicReads
    if (!identity || !await authorize(identity, signal)) throw new ProviderError('input_rejected')
    if (useProxy) throw new ProviderError('unsupported', { transportCode: 'proxy_unavailable' })
    return createAgentWebEgress(() => {
      signal.throwIfAborted()
      const transport = createNodeProviderTransport({
        trustEnvironment: false, allowLocal: true, connectTimeoutMs: 10_000, writeTimeoutMs: 10_000,
        resolve: async () => [{ address, family: 4 }],
      })
      return {
        request(input, active) {
          if (input.method !== 'GET' || input.url !== raw) throw new ProviderError('input_rejected')
          return transport.request({ ...input, allowLocal: true }, active)
        },
        close: () => transport.close(),
      }
    })
  }
  const httpGet: HttpGetPort = {
    async get(input, signal, identity) {
      const egress = await select(input.url, signal, input.useProxy, identity)
      return createAgentHttpGetPort(egress).get(input, signal)
    },
  }
  const open: WebDownloadPort['open'] = async (url, signal, useProxy, identity) => {
    const egress = await select(url, signal, useProxy, identity)
    return egress.open(url, signal, useProxy)
  }
  return { httpGet, open }
}
