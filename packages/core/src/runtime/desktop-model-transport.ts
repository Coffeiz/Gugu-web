import { desktopByokInferenceRoot, desktopByokRefHeader, desktopByokModelIdPattern } from '@gugu/model-gateway/desktop-inference'
import { ProviderError } from '@gugu/model-gateway/providers/errors'
import type { ProviderConfig, ProviderTransportFactory } from '@gugu/model-gateway/providers/contracts'
import { createNodeProviderTransportFactory, desktopModelTransportOptions, desktopTransportOptions, type NodeProviderTransportOptions } from '@gugu/model-gateway/providers/transport/node'

export const desktopCloudInferencePath = '/api/v1/desktop/inference/v1'

export function cloudModelPresetId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return /^cloud_[0-9a-f]{20}_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(value)?.[1]
}

export function cloudVideoUploadUrl(baseUrl: string, presetId: string) {
  return baseUrl.replace(/\/+$/, '') + '/media/video/' + presetId
}

export function cloudObjectUploadUrl(baseUrl: string, presetId: string) {
  return baseUrl.replace(/\/+$/, '') + '/media/object/' + presetId
}

export function cloudSearchUrl(baseUrl: string, presetId: string) {
  return baseUrl.replace(/\/+$/, '') + '/search/' + presetId
}

export function isCloudModelId(value: unknown): value is `cloud_${string}` {
  return cloudModelPresetId(value) !== undefined
}

export function isDesktopHttpModelGateway(modelId: unknown, endpoint: URL): boolean {
  if (endpoint.protocol !== 'http:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return false
  if (isCloudModelId(modelId)) return endpoint.pathname === desktopCloudInferencePath
  // 只接受宿主绑定后的账号模型，实际请求仍须由主进程逐次核对登录源、账号和完整路径。
  return isDesktopByokModelId(modelId) && (endpoint.pathname === desktopByokInferenceRoot
    || endpoint.pathname === desktopByokInferenceRoot + '/api')
}

export function isDesktopByokModelId(value: unknown): value is `byok_${string}` | `host_${string}` {
  return typeof value === 'string' && desktopByokModelIdPattern.test(value)
}

/** 云模型通过当前账号授权代理调用，凭据留在宿主。 */
export function createDesktopRunModelTransport(
  config: ProviderConfig,
  modelId: string | undefined,
  resolveProxy: NodeProviderTransportOptions['resolveProxy'],
  authorize: (modelId: string, url: string, signal: AbortSignal) => Promise<unknown>,
): ProviderTransportFactory {
  const cloudModel = cloudModelPresetId(modelId)
  const accountRef = typeof modelId === 'string' ? desktopByokModelIdPattern.exec(modelId)?.[1] : undefined
  const endpoint = new URL(String(config.base_url))
  // 直连网关前由宿主校验当前账号和完整请求地址。
  const directRelay = isDesktopHttpModelGateway(modelId, endpoint)
  const base = createNodeProviderTransportFactory(directRelay
    ? desktopTransportOptions(true) : { ...desktopModelTransportOptions(config, resolveProxy), ...(accountRef ? { allowLocal: true } : {}) })
  if (!modelId || (!cloudModel && !accountRef)) return base
  return {
    snapshot(selected) {
      const snapshot = base.snapshot(selected)
      return {
        networkIdentity: snapshot.networkIdentity,
        create() {
          const transport = snapshot.create()
          return {
            close: () => transport.close(),
            async request(request, signal) {
              const token = await authorize(modelId, request.url, signal)
              const upload = Boolean(cloudModel && request.method === 'POST' &&
                request.url === cloudVideoUploadUrl(config.base_url ?? '', cloudModel))
              const search = cloudModel && request.url === cloudSearchUrl(config.base_url ?? '', cloudModel)
              const body = request.body
              if (typeof token !== 'string' || !body ||
                  (upload !== (body instanceof Uint8Array || Symbol.asyncIterator in body))) throw new ProviderError('input_rejected')
              const headers = Object.fromEntries(Object.entries(request.headers)
                .filter(([name]) => !['authorization', 'x-api-key', 'api-key', desktopByokRefHeader].includes(name.toLowerCase())))
              return transport.request({
                ...request, body: cloudModel && !upload && !search ? { ...body, model: cloudModel } : body,
                headers: {
                  ...headers, Authorization: 'Bearer ' + token,
                  ...(accountRef ? { [desktopByokRefHeader]: accountRef } : {}),
                },
                allowLocal: Boolean(directRelay || accountRef),
              }, signal)
            },
          }
        },
      }
    },
  }
}
