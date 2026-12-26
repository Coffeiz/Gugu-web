import { createNodeProviderTransport, type NodeProviderTransportOptions } from './providers/transport/node.js'
import { ProviderError, type ProviderTransport } from './providers/index.js'
export { observeRelayBody, type RelayReport, createRelayUsage, createSseObserver, createUsageCollector } from './usage.js'

/** 开发代理可代为解析域名。直连、生产及宿主指定的安全解析器始终固定目标地址。 */
export function modelNetwork(environment: NodeJS.ProcessEnv, connectTimeoutMs = 10_000): NodeProviderTransportOptions {
  const development = environment.NODE_ENV === 'development'
  const snapshot = {
    HTTP_PROXY: environment.http_proxy ?? environment.HTTP_PROXY,
    HTTPS_PROXY: environment.https_proxy ?? environment.HTTPS_PROXY,
    NO_PROXY: environment.no_proxy ?? environment.NO_PROXY,
    ALL_PROXY: environment.all_proxy ?? environment.ALL_PROXY,
    SSL_CERT_FILE: environment.SSL_CERT_FILE, SSL_CERT_DIR: environment.SSL_CERT_DIR,
  }
  return {
    connectTimeoutMs, allowLocal: false, environment: () => snapshot,
    localResolution: development ? undefined : 'authoritative',
  }
}

export function providerNetwork(environment: NodeJS.ProcessEnv, provider?: string, connectTimeoutMs?: number): NodeProviderTransportOptions {
  return {
    ...modelNetwork(environment, connectTimeoutMs),
    allowLocal: ['local', 'ollama'].includes(provider?.trim().toLowerCase() ?? ''),
  }
}

export function modelTransport(options: NodeProviderTransportOptions, allowLocal = options.allowLocal ?? false) {
  return createNodeProviderTransport({ ...options, allowLocal })
}

/** 模型由宿主鉴权后选定。客户端请求体不能覆盖实际投递的模型。 */
export function modelPayload<T extends Record<string, unknown>>(body: T, model: string, protocol?: string) {
  const outbound = { ...body, model }
  if (protocol === 'responses') Object.assign(outbound, { store: false })
  if (protocol === 'openai' && body.stream === true) {
    const options = body.stream_options
    Object.assign(outbound, { stream_options: {
      ...(options && typeof options === 'object' && !Array.isArray(options) ? options : {}),
      include_usage: true,
    } })
  }
  return outbound
}

/** 只适配网关使用的目录 GET 和 JSON POST，保留上游背压和取消语义。 */
export function gatewayRequest(transport: ProviderTransport) {
  return async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
    if (typeof input !== 'string' && !(input instanceof URL)) throw new ProviderError('input_rejected')
    const method = init.method ?? 'GET'
    if ((method !== 'GET' && method !== 'POST') || (init.body != null && typeof init.body !== 'string'))
      throw new ProviderError('input_rejected')
    const signal = init.signal ?? new AbortController().signal
    const upstream = await transport.request({
      url: String(input), method, headers: Object.fromEntries(new Headers(init.headers)),
      body: typeof init.body === 'string' ? new TextEncoder().encode(init.body) : undefined,
    }, signal)
    const { status } = upstream
    if (status < 200 || status >= 600 || (status >= 300 && status < 400)) {
      await upstream.cancel()
      throw new ProviderError('protocol', { status, requestStarted: true })
    }
    const headers = new Headers(upstream.headers)
    // 底层已解压，不能继续传递压缩前的长度和编码。
    headers.delete('content-encoding')
    headers.delete('content-length')
    if (status === 204 || status === 205) {
      await upstream.cancel()
      return new Response(null, { status, headers })
    }
    const iterator = upstream.body[Symbol.asyncIterator]()
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await iterator.next()
          if (cancelled) return
          if (chunk.done) controller.close()
          else controller.enqueue(chunk.value)
        } catch (error) {
          if (cancelled) return
          controller.error(error)
          await upstream.cancel()
        }
      },
      async cancel(reason) {
        cancelled = true
        await upstream.cancel(reason)
        await iterator.return?.()
      },
    }, { highWaterMark: 0 })
    return new Response(stream, { status, headers })
  }
}
