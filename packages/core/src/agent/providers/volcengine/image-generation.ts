import { imageSize } from 'image-size'
import { z } from 'zod'
import type { ProviderTransport } from '../contracts.js'
import {
  downloadGeneratedImageBytes, imageReference, imageResponseBytes,
  type GenerationImage, type ImageGenerationResponse,
} from '../media/image-generation.js'

import { ARK_IMAGE_ORIGIN, SEEDREAM_IMAGE_MODEL, isSeedreamEndpoint, seedreamModel } from './models.js'
export { ARK_IMAGE_ORIGIN, arkImageOrigin, SEEDREAM_IMAGE_MODEL } from './models.js'
export const ARK_REFERENCE_IMAGE_LIMIT = 30_000_000
export const ARK_IMAGE_BODY_LIMIT = 64 * 1024 * 1024

export function isSeedreamImageTarget(model: string) {
  return Boolean(seedreamModel(model)) || isSeedreamEndpoint(model)
}

const imageLimits = {
  '5.5': { maximum: 8_294_400, references: 10, tiers: '1K|1\\.5K|2K', sizeLabel: '1K、1.5K、2K' },
  '5.0': { maximum: 4_624_220, references: 10, tiers: '1K|1\\.5K|2K', sizeLabel: '1K、1.5K、2K' },
  '4.0': { maximum: 16_777_216, references: 14, tiers: '1K|2K|4K', sizeLabel: '1K、2K、4K' },
} as const

function seedreamFamily(model: string) {
  // 已保存的专用接入点按原有配置约定使用 5.5。
  return seedreamModel(model)?.family ?? '5.5'
}

function createSeedreamInput(family: keyof typeof imageLimits) {
  const limits = imageLimits[family]
  const base = z.strictObject({
    prompt: z.string().trim().min(1).max(32_000).describe('生成或编辑要求，建议中文不超过 300 字，英文不超过 600 词。'),
    reference_images: z.array(imageReference).min(1).max(limits.references).optional(),
    size: z.string().regex(new RegExp(`^(?:${limits.tiers}|[1-9]\\d{0,7}x[1-9]\\d{0,7})$`, 'u'))
      .describe(`${limits.sizeLabel} 或宽x高。显式尺寸的像素面积为 921600–${limits.maximum}，宽高比 1:16–16:1。`).optional(),
    watermark: z.boolean().describe('默认不添加可见水印，设为 true 可添加“AI 生成”水印。').optional(),
  }).superRefine((input, context) => {
    if (input.size?.includes('x')) {
      const [width = 0, height = 0] = input.size.split('x').map(Number)
      const area = width * height
      if (area < 921_600 || area > limits.maximum || width > 16 * height || height > 16 * width)
        context.addIssue({ code: 'custom', path: ['size'], message: '输出尺寸超出当前 Seedream 模型的支持范围' })
    }
  })
  if (family === '4.0') return base
  const background = (family === '5.5' ? z.enum(['auto', 'transparent', 'opaque']) : z.enum(['transparent', 'opaque']))
    .describe(family === '5.5' ? '默认自动选择背景。' : '透明背景仅支持输入一张有 Alpha 通道的 PNG 参考图。')
  return base.safeExtend({
    output_format: z.enum(['png', 'jpeg']).describe(family === '5.5' ? '默认 PNG。透明背景须使用 PNG。' : '默认 JPEG。透明背景须明确使用 PNG。').optional(),
    background: background.optional(),
  }).superRefine((input, context) => {
    if (input.background !== 'transparent') return
    if ((input.output_format ?? (family === '5.5' ? 'png' : 'jpeg')) !== 'png')
      context.addIssue({ code: 'custom', path: ['output_format'], message: '透明背景须使用 PNG' })
    if (family === '5.0' && input.reference_images?.length !== 1)
      context.addIssue({ code: 'custom', path: ['reference_images'], message: '该模型的透明背景只支持一张含 Alpha 通道的 PNG 参考图' })
  })
}

const seedreamInputs = {
  '5.5': createSeedreamInput('5.5'),
  '5.0': createSeedreamInput('5.0'),
  '4.0': createSeedreamInput('4.0'),
}
export const seedreamImageInput = seedreamInputs['5.5']
export const seedreamImageInputFor = (model: string) => seedreamInputs[seedreamFamily(model)]

type SeedreamImageInput = z.infer<typeof seedreamImageInput>

const referenceExtensions = new Set(['jpg', 'png', 'webp', 'bmp', 'tiff', 'gif', 'heic', 'heif'])

export function inspectSeedreamReference(bytes: Uint8Array): GenerationImage {
  const { type, width, height } = imageSize(bytes)
  if (!type || !referenceExtensions.has(type) || !width || !height || Math.min(width, height) <= 14 ||
    Math.max(width, height) > 16 * Math.min(width, height) || width * height > 36_000_000 || bytes.byteLength > ARK_REFERENCE_IMAGE_LIMIT)
    throw new Error('参考图超出方舟支持的格式、尺寸或大小')
  return { bytes, mime: 'image/' + (type === 'jpg' ? 'jpeg' : type), extension: type, width, height }
}

const arkError = z.object({ code: z.string() })
const arkResponse = z.object({ error: arkError.optional(), data: z.array(z.object({
  url: z.string().optional(), error: arkError.optional(),
})).nullish() })

export function arkImageFailure(code: string, status: number) {
  if (/^(?:(?:Input|Output)(?:Text|Image))?(?:SensitiveContentDetected|RiskDetection)(?:\.|$)/u.test(code))
    return { code: 'image_content_rejected', message: '火山方舟内容审核未通过，请调整提示词或参考图' }
  if (code === 'ContentSecurityDetectionError')
    return { code: 'image_review_unavailable', message: '火山方舟内容审核服务暂时不可用' }
  if (code === 'ModelNotOpen' || code === 'InvalidEndpointOrModel.NotFound' || status === 404)
    return { code: 'image_model_unavailable', message: '火山方舟模型或接入点不可用，请检查是否已开通' }
  if (code === 'SetLimitExceeded' || code === 'QuotaExceeded.AgentPlanQuotaExceeded')
    return { code: 'image_quota_exceeded', message: '火山方舟账户余额或使用额度不足' }
  if (status === 401 || status === 403)
    return { code: 'image_access_denied', message: '火山方舟鉴权或授权失败，请检查 API Key 和模型权限' }
  if (status === 429)
    return { code: 'image_rate_limited', message: '火山方舟生图触发限流，请稍后再发起' }
  if (/^(?:InvalidParameter|MissingParameter)(?:\.|$)/u.test(code))
    return { code: 'image_invalid_parameter', message: '火山方舟拒绝了生图参数，请检查尺寸、格式及参考图' }
  return { code: 'image_request_rejected', message: '火山方舟未能处理本次生图请求' }
}

export function prepareSeedreamImageRequest(input: SeedreamImageInput, images: readonly GenerationImage[], apiKey: string, model: string) {
  const { reference_images, ...options } = input
  if (images.length !== (reference_images?.length ?? 0)) throw new Error('参考图未完整读取')
  if (!isSeedreamImageTarget(model)) throw new Error('方舟生图模型无效')
  if (seedreamFamily(model) === '5.0' && 'background' in options && options.background === 'transparent') {
    const reference = images[0]
    if (reference?.mime !== 'image/png' || (reference.bytes[25] !== 4 && reference.bytes[25] !== 6))
      throw new Error('透明背景需要含 Alpha 通道的 PNG 参考图')
  }
  const fields = { ...options, watermark: options.watermark ?? false, model, response_format: 'url' }
  const encodedBytes = images.reduce((total, image) => total + 4 * Math.ceil(image.bytes.byteLength / 3)
    + Buffer.byteLength(`data:${image.mime};base64,`) + 4, 0)
  if (Buffer.byteLength(JSON.stringify(fields)) + encodedBytes + 12 > ARK_IMAGE_BODY_LIMIT)
    throw new Error('方舟生图请求超过咕咕请求大小限制')
  const references = images.map(({ bytes, mime }) => `data:${mime};base64,${Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')}`)
  const body = references.length ? { ...fields, image: references.length === 1 ? references[0]! : references } : fields

  return async (transport: ProviderTransport, signal: AbortSignal): Promise<ImageGenerationResponse> => {
    const response = await transport.request({
      url: ARK_IMAGE_ORIGIN + '/api/v3/images/generations', method: 'POST', timeoutMs: 610_000,
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body,
    }, signal)
    const payload = await imageResponseBytes(response, 256 * 1024, signal)
      .then(bytes => arkResponse.parse(JSON.parse(bytes.toString('utf8'))))
      .catch(() => { signal.throwIfAborted(); return null })
    if (response.status !== 200)
      return { status: 'rejected', statusCode: response.status, failure: arkImageFailure(payload?.error?.code ?? '', response.status) }
    const item = payload?.data?.[0]
    const error = payload?.error ?? item?.error
    if (error) return { status: 'rejected', statusCode: 200, failure: arkImageFailure(error.code, 200) }
    if (payload?.data?.length !== 1 || !item?.url) throw new Error('方舟生图响应无有效结果')
    return { status: 'accepted', links: [item.url] }
  }
}

export async function downloadSeedreamImage(transport: ProviderTransport, link: string, signal: AbortSignal, model: string = SEEDREAM_IMAGE_MODEL): Promise<GenerationImage> {
  const bytes = await downloadGeneratedImageBytes(transport, link, signal, 3)
  const { type, width, height } = imageSize(bytes)
  if ((type !== 'jpg' && type !== 'png') || !width || !height || width * height > imageLimits[seedreamFamily(model)].maximum)
    throw new Error('方舟生成图片格式或尺寸无效')
  return { bytes, mime: type === 'jpg' ? 'image/jpeg' : 'image/png', extension: type, width, height }
}
