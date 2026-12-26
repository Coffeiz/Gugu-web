import { channel } from 'node:diagnostics_channel'
import type { ProviderHttpRequest, ProviderConnectionTiming } from '@gugu/model-gateway/providers'

// 仅向进程内订阅者提供耗时，不采集报文、地址、凭据或用户标识。
export const gatewayLatency = channel('gugu.gateway.latency')

export function gatewayRequest(platform: 'qq' | 'telegram' | 'wechat' | 'feishu', input: ProviderHttpRequest): ProviderHttpRequest {
  if (!gatewayLatency.hasSubscribers) return { ...input, reuseProxyTunnel: true }
  const timings: ProviderConnectionTiming = {}
  return {
    ...input, reuseProxyTunnel: true,
    onTiming(sample) {
      Object.assign(timings, sample)
      if (sample.responseHeadersMs !== undefined) gatewayLatency.publish({ platform, stage: 'api', ...timings })
      input.onTiming?.(sample)
    },
  }
}

// 仅追踪当前流实例的首段，不把重启恢复前的耗时算作模型响应时间。
export function observeQqFirstFrame() {
  const opened = performance.now()
  let firstToken: number | undefined
  let sent = false
  return {
    token() { firstToken ??= performance.now() },
    sending() {
      if (sent || firstToken === undefined) return
      sent = true
      const token = firstToken
      const sending = performance.now()
      return (accepted: boolean) => gatewayLatency.publish({
        platform: 'qq', stage: 'first-frame', accepted,
        projectionToTokenMs: token - opened, tokenToSendMs: sending - token,
        sendToReceiptMs: performance.now() - sending,
      })
    },
  }
}
