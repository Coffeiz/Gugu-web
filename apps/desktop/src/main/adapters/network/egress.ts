import type { Session } from 'electron'
import { createNodeProviderTransport, desktopTransportOptions } from '@gugu/core/providers/node'
import type { NodeProviderTransportOptions } from '@gugu/core/providers/node'
import { directDesktopFetch } from '../network.js'
import { resolveDesktopSystemProxy } from './system-proxy.js'

type ProxyResolver = NonNullable<NodeProviderTransportOptions['resolveProxy']>

/** 桌面外部请求的统一装配：Electron 解析系统代理，Node transport 保留共享出站校验。 */
export function createDesktopEgress(options: { session: Session; enabled: () => boolean }) {
  const resolveOriginProxy = (origin: unknown) => resolveDesktopSystemProxy(origin,
    url => options.session.resolveProxy(url))

  const resolveProxy: ProxyResolver = async (url, signal) => {
    signal.throwIfAborted()
    if (!options.enabled()) return undefined
    const proxy = await resolveOriginProxy(url.origin)
    signal.throwIfAborted()
    return proxy
  }

  return {
    resolveProxy,
    resolveOriginProxy,
    fetch(input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]): ReturnType<typeof fetch> {
      return options.enabled()
        ? options.session.fetch(input instanceof URL ? input.href : input, init)
        : directDesktopFetch(input, init)
    },
    createTransport() {
      return createNodeProviderTransport(desktopTransportOptions(false, resolveProxy))
    },
  }
}
