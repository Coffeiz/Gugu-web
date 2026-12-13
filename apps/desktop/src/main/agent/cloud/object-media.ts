import type { FileHandle } from 'node:fs/promises'
import { requestJson } from '#core-source/agent/providers/http.js'
import { ProviderError } from '#core-source/agent/providers/errors.js'
import type { ProviderConfig, ProviderTransportFactory } from '#core-source/agent/providers/contracts.js'
import { createNodeProviderTransport } from '#core-source/agent/providers/transport/node.js'
import { cloudObjectUploadUrl } from '#core-source/runtime/desktop-model-transport.js'
import type { Block } from '#core-source/agent/models.js'

export async function uploadCloudObject(
  config: ProviderConfig, presetId: string, factory: ProviderTransportFactory, file: FileHandle,
  kind: 'image' | 'video', mime: string, size: number, digest: (value: unknown) => string, signal: AbortSignal,
  createStorage = () => createNodeProviderTransport({ trustEnvironment: false }),
): Promise<Block> {
  const transport = factory.snapshot(config).create()
  let response: Record<string, unknown>
  try {
    response = await requestJson({ transport, digest }, {
      url: cloudObjectUploadUrl(config.base_url ?? '', presetId), method: 'POST',
      headers: { 'content-type': 'application/json' }, body: { kind, mime, size },
    }, signal)
  } finally { await transport.close() }
  const { upload_url, reference } = response
  if (typeof upload_url !== 'string' || typeof reference !== 'string' ||
    !/^gugu-media:\/\/[a-f0-9-]{36}$/.test(reference)) throw new ProviderError('protocol')
  const url = new URL(upload_url)
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.searchParams.has('X-Amz-Signature'))
    throw new ProviderError('input_rejected')

  const storage = createStorage()
  try {
    const result = await storage.request({
      url: upload_url, method: 'PUT', bodyLength: size, timeoutMs: 180_000,
      headers: { 'content-type': mime, 'if-none-match': '*' },
      body: file.createReadStream({ start: 0, end: size - 1, autoClose: false }),
    }, signal)
    await result.cancel()
    if (result.status < 200 || result.status >= 300) throw new ProviderError('upstream', { status: result.status })
  } finally { await storage.close() }
  return kind === 'image' ? { type: 'image', source: { type: 'url', url: reference } }
    : { type: 'video_url', video_url: { url: reference } }
}
