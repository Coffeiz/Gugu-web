import { z } from 'zod'
import type { ProviderHttpResponse, ProviderTransport } from '../contracts.js'

export const imageReference = z.union([
  z.strictObject({ path: z.string().min(1).max(2048) }),
  z.strictObject({ attach_id: z.string().regex(/^(?:[0-9a-f]{16}|[0-9a-f]{32})$/u) }),
])
export type ImageReference = z.infer<typeof imageReference>
export type GenerationImage = { bytes: Uint8Array; mime: string; extension: string; width: number; height: number }
export type ImageGenerationResponse =
  | { status: 'accepted'; links: (string | null)[] }
  | { status: 'rejected'; statusCode: number; failure?: { code: string; message: string } }

export async function imageResponseBytes(response: ProviderHttpResponse, limit: number, signal: AbortSignal) {
  try {
    if (Number(response.headers['content-length']) > limit) throw new Error('图片响应超过大小限制')
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      signal.throwIfAborted()
      size += chunk.byteLength
      if (size > limit) throw new Error('图片响应超过大小限制')
      chunks.push(chunk)
    }
    return Buffer.concat(chunks, size)
  } finally { await response.cancel() }
}

const redirectStatuses = new Set([301, 302, 303, 307, 308])

export async function downloadGeneratedImageBytes(
  transport: ProviderTransport, link: string, signal: AbortSignal, maxRedirects = 0,
) {
  let url = new URL(link)
  const deadline = performance.now() + 60_000
  for (let hop = 0; ; hop++) {
    signal.throwIfAborted()
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw new Error('图片下载地址无效')
    const timeoutMs = Math.ceil(deadline - performance.now())
    if (timeoutMs <= 0) throw new Error('图片下载超时')
    const response = await transport.request({ url: url.href, method: 'GET', headers: {}, timeoutMs }, signal)
    if (response.status === 200) return imageResponseBytes(response, 24 * 1024 * 1024, signal)
    await response.cancel()
    const location = response.headers.location
    if (hop >= maxRedirects || !location || !redirectStatuses.has(response.status)) throw new Error('图片下载失败')
    url = new URL(location, url)
  }
}
