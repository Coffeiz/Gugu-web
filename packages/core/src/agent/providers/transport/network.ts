import { throwIfCancelled } from '../errors.js'
import { BlockList, isIP } from 'node:net'
import { lookup } from 'node:dns/promises'
import { ProviderError } from '../errors.js'

import { isPublicAddress, isLocalHostname } from '@gugu/sandbox/public-address'
export { isPublicAddress } from '@gugu/sandbox/public-address'

/**
 * 假 IP 段：本地 DNS 被 TUN 或代理接管后返回的合成地址（Clash/mihomo 默认 198.18.0.0/16）。
 * 这类地址不代表真实目标，既不能作为连接目标，也不能用来判断目标是否公网。
 */
const syntheticAddresses = new BlockList()
syntheticAddresses.addSubnet('198.18.0.0', 15, 'ipv4')
syntheticAddresses.addSubnet('2001:2::', 48, 'ipv6')

export function isSyntheticAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return syntheticAddresses.check(address, 'ipv4')
  if (family === 6) return syntheticAddresses.check(address, 'ipv6')
  return false
}

/**
 * 明确的私网/回环/链路本地地址。
 * 代理模式用它判断「目标是否指向内网」：合成地址与特殊用途段（如 Teredo）
 * 不是私网，不能据此把真实公网域名判成非法目标。
 */
const privateV4 = new BlockList()
const privateV6 = new BlockList()
for (const [network, prefix] of [['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]] as const)
  privateV4.addSubnet(network, prefix, 'ipv4')
for (const [network, prefix] of [['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]] as const)
  privateV6.addSubnet(network, prefix, 'ipv6')

export function isPrivateAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return privateV4.check(address, 'ipv4')
  if (family !== 6) return false
  if (address.includes('%')) return true
  const normalized = address.toLowerCase()
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice('::ffff:'.length)
    return /^[0-9.]+$/.test(mapped) ? isPrivateAddress(mapped) : true
  }
  return normalized === '::' || privateV6.check(address, 'ipv6')
}

export interface ResolvedAddress { readonly address: string; readonly family: 4 | 6 }
export type AddressResolver = (hostname: string) => Promise<readonly ResolvedAddress[]>
export const resolveAddresses: AddressResolver = async hostname => (await lookup(hostname, { all: true, verbatim: true }))
  .filter((item): item is ResolvedAddress => item.family === 4 || item.family === 6)

/** 校验与真实连接共用同一次DNS结果；混合公私地址整体拒绝。 */
export async function resolvePinnedTarget(raw: string, options: { signedWebGet?: boolean; allowLocal?: boolean; resolve?: AddressResolver; signal?: AbortSignal; timeoutMs?: number; proxyResolved?: boolean; localResolution?: 'advisory' | 'authoritative' } = {}): Promise<{ url: URL; target: ResolvedAddress }> {
  let url: URL
  try { url = new URL(raw) } catch { throw new ProviderError('input_rejected') }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || !url.hostname)
    throw new ProviderError('input_rejected')
  const signedWebGet = options.signedWebGet && url.protocol === 'https:' && !options.allowLocal
  for (const name of url.searchParams.keys()) {
    if (/^(api[_-]?key|secret|authorization)$/i.test(name) || (!signedWebGet && /^(token|access_token)$/i.test(name)))
      throw new ProviderError('input_rejected')
  }
  throwIfCancelled(options.signal)
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const family = isIP(hostname)
  if (family) {
    // 字面地址不经过域名解析：代理最终也要连它，必须先判定是否公网地址。
    if (!options.allowLocal && !isPublicAddress(hostname)) throw new ProviderError('input_rejected')
    return { url, target: { address: hostname, family: family as 4 | 6 } }
  }
  // 代理模式下代理端会重新解析域名，本地无法确认目标时只放行明显不指向本机的名字。
  if (options.proxyResolved && !options.allowLocal && isLocalHostname(hostname)) throw new ProviderError('input_rejected')
  // 本地解析是否权威：走代理时代理解析才是权威解析方，本地解析只是尽力而为的私网提示，
  // 失败不应打掉整条请求；直连时本地解析是唯一来源，必须成功。
  const localResolution = options.localResolution ?? (options.proxyResolved ? 'advisory' : 'authoritative')
  let targets: readonly ResolvedAddress[]
  try {
    targets = await new Promise<readonly ResolvedAddress[]>((resolve, reject) => {
      const cancel = () => { cleanup(); reject(new ProviderError('cancelled')) }
      const timer = setTimeout(() => { cleanup(); reject(new ProviderError('timeout', { retryable: true, requestStarted: false, timeoutPhase: 'connect' })) }, options.timeoutMs ?? 10_000)
      timer.unref()
      const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel) }
      options.signal?.addEventListener('abort', cancel, { once: true })
      void Promise.resolve().then(() => (options.resolve ?? resolveAddresses)(hostname)).then(value => { cleanup(); resolve(value) }, error => { cleanup(); reject(error) })
    })
  } catch (error) {
    const cancelled = error instanceof ProviderError && error.code === 'cancelled'
    // 尽力而为的本地解析失败没有信息量：不能让一次本地 DNS 抖动把整条请求打掉。
    // 权威模式（服务端 DoH 之类的唯一判定来源）保持 fail-closed。
    if (localResolution === 'advisory' && !cancelled) return { url, target: { address: hostname, family: 4 } }
    if (error instanceof ProviderError) throw new ProviderError(error.code, { ...error.options, transportHop: 'dns' })
    throw new ProviderError('network', { retryable: true, requestStarted: false, transportHop: 'dns' })
  }
  throwIfCancelled(options.signal)
  if (!targets.length || targets.some(item => !isIP(item.address))) throw new ProviderError('input_rejected')
  if (options.proxyResolved && localResolution === 'advisory') {
    // 代理端才是权威解析方：本地结果可能是合成地址，也可能被污染成看起来像私网的地址，
    // 用「非公网」当拒绝依据会误杀真实公网域名；只在结果明确指向内网时拒绝。
    if (!options.allowLocal && targets.some(item => isPrivateAddress(item.address))) throw new ProviderError('input_rejected')
    return { url, target: { address: hostname, family: 4 } }
  }
  if (!options.allowLocal && targets.some(item => !isPublicAddress(item.address))) throw new ProviderError('input_rejected')
  return { url, target: targets[0]! }
}
