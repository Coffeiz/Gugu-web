import { randomUUID } from 'node:crypto'
import { imageSize } from 'image-size'
import { z } from 'zod'
import type { ProviderHttpResponse, ProviderTransport } from '../contracts.js'
import { byteSource, prepareMultipartBody } from '../media.js'

export const MINIMAX_IMAGE_MODEL = 'MiniMax-H3-Image'
export const MINIMAX_IMAGE_ORIGIN = 'https://api.minimax.cn'

export function minimaxImageOrigin(value: string | undefined): string | null {
  const match = /^(https:\/\/api\.minimax\.(?:cn|io))(?:\/v1)?\/?$/u.exec(value?.trim() ?? '')
  return match?.[1] ?? null
}
export const MAX_REFERENCE_IMAGE_BYTES = 64 * 1024 * 1024

const reference = z.union([
  z.strictObject({ path: z.string().min(1).max(2048) }),
  z.strictObject({ attach_id: z.string().regex(/^(?:[0-9a-f]{16}|[0-9a-f]{32})$/u) }),
])
const dimensions = (value: string, separator: string) => value.split(separator).map(Number)
export const minimaxImageInput = z.strictObject({
  prompt: z.string().trim().min(1).refine(value => [...value].length <= 32_000),
  reference_images: z.array(reference).min(1).max(16).optional(),
  n: z.number().int().min(1).max(4).optional(),
  size: z.string().regex(/^(?:auto|[1-9]\d{0,7}x[1-9]\d{0,7})$/u)
    .describe('用户指定像素尺寸时填写宽x高，例如 2048x2048。填写具体尺寸时省略 aspect_ratio 和 area。').optional(),
  aspect_ratio: z.string().regex(/^(?:auto|[1-9]\d{0,2}:[1-9]\d{0,2})$/u)
    .describe('用户指定画幅时填写对应比例，如正方形 1:1、横版 16:9、竖版 9:16。由供应商选择时可以省略。').optional(),
  area: z.enum(['1K', '2K', '4K']).optional(),
  output_format: z.enum(['jpeg', 'png', 'webp']).optional(),
}).superRefine((value, context) => {
  if (value.size && value.size !== 'auto') {
    const [width, height] = dimensions(value.size, 'x')
    const area = width! * height!
    if (value.aspect_ratio !== undefined || value.area !== undefined || area < 655_360 || area > 20_000_000
      || width! > 3 * height! || height! > 3 * width!) {
      context.addIssue({ code: 'custom', path: ['size'], message: '输出尺寸无效或与宽高比、面积档冲突' })
    }
  }
  if (value.aspect_ratio && value.aspect_ratio !== 'auto') {
    const [width, height] = dimensions(value.aspect_ratio, ':')
    if (width! > 300 || height! > 300 || width! > 3 * height! || height! > 3 * width!) {
      context.addIssue({ code: 'custom', path: ['aspect_ratio'], message: '输出宽高比无效' })
    }
  }
})
export type MiniMaxImageInput = z.infer<typeof minimaxImageInput>
export type ImageReference = z.infer<typeof reference>
export type GenerationImage = { bytes: Uint8Array; mime: string; extension: string; width: number; height: number }

export function inspectGenerationImage(bytes: Uint8Array, referenceImage = false): GenerationImage {
  const { type, width, height } = imageSize(bytes)
  const format = type === 'jpg' ? ['image/jpeg', 'jpg']
    : type === 'png' || type === 'webp' || (referenceImage && (type === 'heic' || type === 'heif'))
      ? [`image/${type}`, type] : null
  if (!format || !width || !height || (referenceImage
    ? Math.min(width, height) < 128 || Math.max(width, height) > 8192 || Math.max(width, height) > 4 * Math.min(width, height)
    : width * height > 20_000_000)) throw new Error('图片格式或尺寸不受支持')
  return { bytes, mime: format[0]!, extension: format[1]!, width, height }
}

async function responseBytes(response: ProviderHttpResponse, limit: number, signal: AbortSignal) {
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

export async function prepareMiniMaxImageRequest(input: MiniMaxImageInput, images: readonly GenerationImage[], apiKey: string, baseUrl: string) {
  const { reference_images, ...options } = input
  if (images.length !== (reference_images?.length ?? 0)) throw new Error('参考图未完整读取')
  const fields = { ...options, n: options.n ?? 1, model: MINIMAX_IMAGE_MODEL, response_format: 'url', stream: false }
  const multipart = images.length ? prepareMultipartBody(fields, images.map(({ bytes, mime, extension }, index) => ({
    fieldName: 'image[]', name: `reference-${index + 1}.${extension}`, mime, source: byteSource(bytes),
  })), `gugu-${randomUUID()}`) : null
  const bodyLength = images.reduce((total, image) => total + image.bytes.byteLength, multipart?.overheadBytes ?? 0)
  if (bodyLength > MAX_REFERENCE_IMAGE_BYTES) throw new Error('参考图请求超过大小限制')
  const origin = minimaxImageOrigin(baseUrl)
  if (!origin) throw new Error('MiniMax 生图接口地址无效')
  const url = `${origin}/v1/images/${images.length ? 'edits' : 'generations'}`
  return async (transport: ProviderTransport, signal: AbortSignal) => {
    const response = await transport.request({
      url, method: 'POST', timeoutMs: 610_000,
      ...(multipart ? { body: multipart.body(signal), bodyLength } : { body: fields }),
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': multipart?.contentType ?? 'application/json' },
    }, signal)
    if (response.status !== 200) {
      await response.cancel()
      return { status: 'rejected' as const, statusCode: response.status }
    }
    const { data } = z.object({ data: z.array(z.object({ url: z.string().optional(), error: z.unknown().optional() })).length(fields.n) })
      .parse(JSON.parse((await responseBytes(response, 256 * 1024, signal)).toString('utf8')))
    return { status: 'accepted' as const, links: data.map(item => item.error ? null : item.url ?? null) }
  }
}

export async function downloadMiniMaxImage(transport: ProviderTransport, link: string, signal: AbortSignal): Promise<GenerationImage> {
  const url = new URL(link)
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) throw new Error('图片下载地址无效')
  const response = await transport.request({ url: url.href, method: 'GET', headers: {}, timeoutMs: 60_000 }, signal)
  if (response.status !== 200) { await response.cancel(); throw new Error('图片下载失败') }
  return inspectGenerationImage(await responseBytes(response, 24 * 1024 * 1024, signal))
}
