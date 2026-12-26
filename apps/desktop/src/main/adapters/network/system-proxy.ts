import { DesktopError } from '../../core-host.js'
import type { ProxyEndpoint } from '@gugu/core/providers/node'

/** 将 Electron 系统代理解析结果限制为共享 Node transport 接受的代理契约。 */
export async function resolveDesktopSystemProxy(
  origin: unknown,
  resolve: (url: string) => Promise<string>,
): Promise<ProxyEndpoint | undefined> {
  if (typeof origin !== 'string') throw new DesktopError('invalid_request', '代理目标无效')
  let target: URL
  try { target = new URL(origin) } catch { throw new DesktopError('invalid_request', '代理目标无效') }
  if (target.origin !== origin || !['http:', 'https:'].includes(target.protocol))
    throw new DesktopError('invalid_request', '代理目标无效')
  if (['localhost', '127.0.0.1', '[::1]'].includes(target.hostname)) return
  const [kind, address] = (await resolve(target.origin)).split(';')[0]!.trim().split(/\s+/)
  if (kind === 'DIRECT') return
  if (!address || !['PROXY', 'HTTP', 'HTTPS'].includes(kind ?? ''))
    throw new DesktopError('unsupported', '当前系统代理类型不受支持')
  let endpoint: URL
  try { endpoint = new URL(`${kind === 'HTTPS' ? 'https' : 'http'}://${address}`) }
  catch { throw new DesktopError('invalid_request', '系统代理地址无效') }
  if (endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash)
    throw new DesktopError('invalid_request', '系统代理地址无效')
  return { url: endpoint.href }
}
