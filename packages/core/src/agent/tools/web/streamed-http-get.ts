import type { ProviderHttpResponse, ProviderTransport } from '@gugu/model-gateway/providers/contracts'

/** 宿主决定代理和公网校验。网页读取和流式下载只负责各自的传输生命周期。 */
export function createAgentWebEgress(createTransport: (signal: AbortSignal, useProxy?: boolean) => ProviderTransport) {
  return {
    createTransport,
    async withTransport<T>(signal: AbortSignal, execute: (transport: ProviderTransport) => Promise<T>, useProxy?: boolean) {
      const transport = createTransport(signal, useProxy)
      try { return await execute(transport) }
      finally { await transport.close?.() }
    },
    async open(url: string, signal: AbortSignal, useProxy?: boolean) {
      return openStreamedAgentGet(createTransport(signal, useProxy), url, signal)
    },
  }
}

/** 流由调用方消费，消费结束、失败或取消后释放出站连接。 */
export async function openStreamedAgentGet(transport: ProviderTransport, url: string, signal: AbortSignal): Promise<ProviderHttpResponse> {
  let response: ProviderHttpResponse
  try {
    response = await transport.request({ url, method: 'GET', signedWebGet: true, headers: { 'User-Agent': 'Gugu-web/1.0' }, timeoutMs: 30_000 }, signal)
  } catch (error) {
    await transport.close?.()
    throw error
  }
  let closing: Promise<void> | undefined
  function close(reason?: unknown) {
    closing ??= Promise.resolve().then(() => response.cancel(reason)).finally(() => transport.close?.())
    return closing
  }
  const abort = () => { void close(signal.reason).catch(() => undefined) }
  if (signal.aborted) {
    await close(signal.reason)
    signal.throwIfAborted()
  }
  signal.addEventListener('abort', abort, { once: true })
  const release = (reason?: unknown) => {
    signal.removeEventListener('abort', abort)
    return close(reason)
  }
  return {
    status: response.status, headers: response.headers,
    body: (async function* () { try { yield* response.body } finally { await release() } })(),
    cancel: release,
  }
}
