import { createHash } from 'node:crypto'
import { z } from 'zod'
import { dataContext } from '../../../contracts/index.js'
import type { SqlDataRuntime } from '../../../data/runtime.js'
import type { Json, RunIdentity, ToolCall, ToolResult } from '../../models.js'
import {
  downloadMiniMaxImage, inspectGenerationImage, MAX_REFERENCE_IMAGE_BYTES, minimaxImageInput, prepareMiniMaxImageRequest,
  type GenerationImage, type ImageReference,
} from '@gugu/model-gateway/providers/minimax/image-generation'
export { MINIMAX_IMAGE_MODEL, MINIMAX_IMAGE_ORIGIN, minimaxImageOrigin, minimaxImageInput, inspectGenerationImage, prepareMiniMaxImageRequest, downloadMiniMaxImage, MAX_REFERENCE_IMAGE_BYTES } from '@gugu/model-gateway/providers/minimax/image-generation'
import {
  ARK_IMAGE_BODY_LIMIT, ARK_REFERENCE_IMAGE_LIMIT, downloadSeedreamImage, inspectSeedreamReference, prepareSeedreamImageRequest, seedreamImageInputFor,
} from '@gugu/model-gateway/providers/volcengine/image-generation'
import type { ImageGenerationResponse } from '@gugu/model-gateway/providers/media/image-generation'
export { imageGenerationDestination } from '@gugu/model-gateway/providers/media/image-destination'
import type { ProviderTransport } from '@gugu/model-gateway/providers/contracts'
import type { ToolDefinition, ToolScope } from '../contracts.js'
import { readMediaFile, type ReadableMediaFile } from '../files/media-file.js'
import type { ImSendFileInput, ImSendFilePort } from '../files/send-file.js'

type Completed = Extract<ToolResult, { kind: 'completed' }>
type Waiting = Extract<ToolResult, { kind: 'waiting' }>
type Binding =
  | { provider?: 'minimax'; apiKey: string; baseUrl: string; version: string }
  | { provider: 'volcengine'; apiKey: string; baseUrl: string; model: string; version: string }
  | { managed: true; version: string; priceCny: string; provider?: 'minimax' }
  | { managed: true; version: string; selfHosted: true; provider: 'volcengine' | 'minimax'; model: string }

function imageGenerationProviderLabel(binding: Binding) {
  if ('managed' in binding) return 'selfHosted' in binding ? '自部署服务器' : '咕咕云'
  return binding.provider === 'volcengine' ? '火山方舟' : 'MiniMax'
}
export function imageGenerationConfirmationSummary(binding: Binding, references: number, count: number) {
  return `将向 ${imageGenerationProviderLabel(binding)} 发送 ${references} 张参考图并请求生成 ${count} 张图片，可能产生费用`
}

type SavedImage = { file_path: string; name: string; ext: string; mime: string; kind: 'image'; size_bytes: number; img_width: number; img_height: number }
export type ImageGenerationPorts = {
  core: SqlDataRuntime
  authorize(identity: RunIdentity, signal: AbortSignal): Promise<boolean>
  binding(identity: RunIdentity, signal: AbortSignal): Promise<Binding | null>
  openReference(reference: ImageReference, scope: ToolScope, call: ToolCall): Promise<ReadableMediaFile | Waiting | { error: string } | null>
  confirm(scope: ToolScope, call: ToolCall, summary: { references: number; count: number; fingerprint: string }): Promise<true | Waiting | { error: string }>
  withTransport<T>(signal: AbortSignal, run: (transport: ProviderTransport) => Promise<T>): Promise<T>
  generateManaged?(version: string, requestId: string, args: unknown, references: readonly GenerationImage[], signal: AbortSignal): Promise<GenerationImage[]>
  store(scope: ToolScope, call: ToolCall, name: string, bytes: Uint8Array):
    Promise<{ name: string; path: string; size_bytes: number }>
  sendImAttachment?: ImSendFilePort['send']
}

function savedImageResult(images: SavedImage[], expected: number): Completed {
  return {
    kind: 'completed', successful: images.length > 0, mutated: images.length > 0,
    value: {
      status: images.length === expected ? 'completed' : images.length ? 'partial' : 'failed',
      succeeded: images.length, failed: expected - images.length,
      media: images.map(({ file_path, name }) => ({ filePath: file_path, fileName: name })),
    },
    ...(images.length ? { artifact: { kind: 'generated_images', files: images } } : {}),
  }
}

function refused(error: string): Completed {
  return { kind: 'completed', executed: false, mutated: false, successful: false, value: { error } }
}

function operationId(method: string, identity: RunIdentity, roundId: string, call: ToolCall) {
  const hash = createHash('sha256').update(JSON.stringify([method, identity.ownerId, identity.sessionId, identity.runId, roundId, call.id])).digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

export function createImageGenerationTool(ports: ImageGenerationPorts, selected: Binding): ToolDefinition {
  const ark = 'provider' in selected && selected.provider === 'volcengine' ? selected : null
  const arkSchema = ark && seedreamImageInputFor(ark.model)
  const schema = arkSchema || minimaxImageInput
  const providerLabel = imageGenerationProviderLabel(selected)
  const { $schema: _dialect, ...parameters } = z.toJSONSchema(schema, { io: 'input', target: 'draft-7' })
  const attempt = 'agent.generate_image.attempt'
  const outcome = 'agent.generate_image.outcome'
  const absent = new Error('生图结果尚未记录')
  const unknown: ToolResult = { kind: 'unknown' }

  async function readOutcome(identity: RunIdentity, roundId: string, call: ToolCall, args: unknown) {
    return (await ports.core.operationWithTransaction<Completed>(dataContext(identity.ownerId),
      operationId(outcome, identity, roundId, call), outcome, { args }, async () => { throw absent })).result
  }

  async function storeImage(scope: ToolScope, call: ToolCall, image: GenerationImage, ordinal: number): Promise<SavedImage> {
    const saved = await ports.store(scope, call, `生成图片 ${ordinal}.${image.extension}`, image.bytes)
    return { file_path: saved.path, name: saved.name.slice(0, -image.extension.length - 1), ext: image.extension,
      mime: image.mime, kind: 'image', size_bytes: saved.size_bytes, img_width: image.width, img_height: image.height }
  }

  async function deliver(result: Completed, identity: RunIdentity, roundId: string, call: ToolCall, signal: AbortSignal): Promise<Completed> {
    const send = ports.sendImAttachment
    const value = result.value
    if (!send || !value || typeof value !== 'object' || Array.isArray(value) || !('media' in value) || !Array.isArray(value.media))
      return result
    const media = []
    for (const image of value.media as Array<{ filePath?: string; attachmentId?: string; fileName: string }>) {
      // 旧运行的结果回执仍可能引用聊天附件。
      const source: Pick<ImSendFileInput, 'filePath' | 'attachId'> = image.filePath
        ? { filePath: image.filePath } : { attachId: image.attachmentId }
      signal.throwIfAborted()
      const delivery = await send({ identity, roundId, toolCallId: call.id, ...source, signal })
        .catch(() => { signal.throwIfAborted(); return 'unknown' as const })
      media.push({ ...image, delivery })
    }
    return { ...result, value: { ...value, media } }
  }

  return {
    definition: { name: 'generate_image', schema: { type: 'function', function: {
      name: 'generate_image',
      description: '按文本生成图片，或用 reference_images 对参考图进行编辑。每项使用 path 或 attach_id，可混用并按顺序引用。提交后可能计费。'
        + '图片保存到个人文件的下载文件夹，并在当前会话自动交付，无需再调用 send_item。'
        + (ark ? '当前使用火山方舟 Seedream，每次生成一张。指定宽高比时用 size 填具体像素尺寸，例如 2:3 竖图可填 1536x2304。分辨率档位和输出格式以当前参数定义为准。' : ''),
      parameters: parameters as Record<string, Json>,
    } } },
    effect: 'write',
    requiresInteraction: true,
    confirmationReplay: true,
    strictArrayFields: ['reference_images'],
    validate: input => schema.safeParse(input),
    async reconcile(input, identity, call) {
      const args = schema.safeParse(input)
      const signal = new AbortController().signal
      if (!args.success || !await ports.authorize(identity, signal)) return unknown
      try { return await deliver(await readOutcome(identity, identity.roundId, call, args.data), identity, identity.roundId, call, signal) }
      catch { return unknown }
    },
    async execute(input, scope, call) {
      const { identity, roundId, signal } = scope
      const args = schema.parse(input)
      const count = 'n' in args ? args.n ?? 1 : 1
      const checkBinding = async () => {
        if (!await ports.authorize(identity, signal)) return '当前生图配置或授权已变化，请重新发起'
        const binding = await ports.binding(identity, signal)
        if (!binding && 'managed' in selected) return '无法核实咕咕云生图配置，请检查网络、登录和模型设置'
        return binding?.version === selected.version ? null : '当前生图配置或授权已变化，请重新发起'
      }
      const initialError = await checkBinding()
      if (initialError) return refused(initialError)
      try { return await deliver(await readOutcome(identity, roundId, call, args), identity, roundId, call, signal) }
      catch (error) { if (error !== absent) return unknown }

      const images: GenerationImage[] = []
      let remaining = ark ? Math.floor(ARK_IMAGE_BODY_LIMIT * 3 / 4) : MAX_REFERENCE_IMAGE_BYTES
      let request: ((transport: ProviderTransport, signal: AbortSignal) => Promise<ImageGenerationResponse>) | undefined
      try {
        for (const reference of args.reference_images ?? []) {
          const source = await ports.openReference(reference, scope, call)
          if (source && 'kind' in source) return source
          if (!source || 'error' in source) return refused('参考图不可访问，请检查文件或会话附件权限')
          const bytes = await readMediaFile(source, ark ? Math.min(remaining, ARK_REFERENCE_IMAGE_LIMIT) : remaining, signal)
          const image = ark ? inspectSeedreamReference(bytes) : inspectGenerationImage(bytes, true)
          images.push(image)
          remaining -= image.bytes.byteLength
        }
        if (ark && arkSchema && 'apiKey' in ark) request = prepareSeedreamImageRequest(arkSchema.parse(input), images, ark.apiKey, ark.model)
        else if ('apiKey' in selected)
          request = await prepareMiniMaxImageRequest(minimaxImageInput.parse(input), images, selected.apiKey, selected.baseUrl)
      } catch {
        signal.throwIfAborted()
        return refused('参考图格式、尺寸或大小无效，未提交生图请求')
      }
      const fingerprint = createHash('sha256').update(selected.version)
      for (const image of images) fingerprint.update(createHash('sha256').update(image.bytes).digest())
      const confirmation = await ports.confirm(scope, call, {
        count, references: images.length, fingerprint: fingerprint.digest('hex'),
      })
      if (confirmation !== true) return 'kind' in confirmation ? confirmation : refused(confirmation.error)
      const confirmedError = await checkBinding()
      if (confirmedError) return refused(confirmedError)

      const context = dataContext(identity.ownerId)
      const argsReceipt = { args }
      try {
        const result = await ports.withTransport(signal, async transport => {
          const receipt = await ports.core.operationWithTransaction(context, operationId(attempt, identity, roundId, call),
            attempt, argsReceipt, async () => ({ submitted: true }), { signal })
          if (receipt.replayed) return readOutcome(identity, roundId, call, args)
          signal.throwIfAborted()
          if ('managed' in selected && ports.generateManaged) {
            let generated: GenerationImage[]
            try {
              generated = await ports.generateManaged(selected.version, operationId(attempt, identity, roundId, call), args, images, signal)
            } catch (error) {
              signal.throwIfAborted()
              return refused(error instanceof Error ? error.message : '咕咕云生图失败')
            }
            const saved: SavedImage[] = []
            for (const [index, image] of generated.entries()) {
              signal.throwIfAborted()
              if (await checkBinding()) continue
              try { saved.push(await storeImage(scope, call, image, index + 1)) }
              catch { signal.throwIfAborted() }
            }
            return savedImageResult(saved, count)
          }
          const response = await request!(transport, signal).catch(() => {
            signal.throwIfAborted()
            return null
          })
          if (!response || (response.status === 'rejected' && (response.statusCode === 408 || (ark && response.statusCode === 499) || response.statusCode >= 500)))
            return { kind: 'completed', successful: false, mutated: false,
              value: { status: 'unknown', error: `生图结果未知，${providerLabel}可能仍在处理并计费。本次未自动重发。` } } satisfies Completed
          if (response.status === 'rejected') return {
            kind: 'completed', successful: false, mutated: false, value: response.failure ? { code: response.failure.code, error: response.failure.message }
              : { error: '生图供应商拒绝了本次请求' },
          } satisfies Completed
          const saved: SavedImage[] = []
          for (const [index, link] of response.links.entries()) {
            signal.throwIfAborted()
            if (!link || await checkBinding()) continue
            try {
              const image = ark ? await downloadSeedreamImage(transport, link, signal, ark.model) : await downloadMiniMaxImage(transport, link, signal)
              if (!await checkBinding()) saved.push(await storeImage(scope, call, image, index + 1))
            } catch { signal.throwIfAborted() }
          }
          if (ark && !saved.length) return {
            kind: 'completed', successful: false, mutated: false,
            value: { status: 'failed', code: 'image_delivery_failed', error: '火山方舟已返回图片，但下载或保存失败' },
          } satisfies Completed
          return savedImageResult(saved, response.links.length)
        })
        const recorded = await ports.core.operationWithTransaction(context, operationId(outcome, identity, roundId, call),
          outcome, argsReceipt, async () => result)
        return await deliver(recorded.result, identity, roundId, call, signal)
      } catch {
        return unknown
      }
    },
  }
}

/** 桌面端只传图片内容，服务端按已绑定模型重新校验参数、格式和大小。 */
export async function prepareRemoteImages(binding: Exclude<Binding, { managed: true }>, fields: Record<string,unknown>, encoded: string[]) {
  const ark = binding.provider === 'volcengine' ? binding : null
  const schema = ark ? seedreamImageInputFor(ark.model) : minimaxImageInput
  const args = schema.parse({ ...fields, reference_images: encoded.length ? encoded.map((_,i) => ({ path: String(i) })) : undefined })
  let remaining = ark ? Math.floor(ARK_IMAGE_BODY_LIMIT * 3 / 4) : MAX_REFERENCE_IMAGE_BYTES
  const references = encoded.map(value => {
    const bytes = Buffer.from(value,'base64')
    remaining -= bytes.length
    if (remaining < 0 || bytes.toString('base64') !== value || (ark && bytes.length > ARK_REFERENCE_IMAGE_LIMIT)) throw new Error('参考图无效')
    return ark ? inspectSeedreamReference(bytes) : inspectGenerationImage(bytes,true)
  })
  const send = ark ? prepareSeedreamImageRequest(seedreamImageInputFor(ark.model).parse(args), references, binding.apiKey, ark.model)
    : await prepareMiniMaxImageRequest(minimaxImageInput.parse(args), references, binding.apiKey, binding.baseUrl)
  return async (transport: ProviderTransport, signal: AbortSignal) => {
    const response = await send(transport, signal)
    if (response.status !== 'accepted') throw new Error('生图请求失败')
    const images: string[] = []
    let limit = 48 * 1024 * 1024
    for (const link of response.links) {
      if (!link) continue
      const image = ark ? await downloadSeedreamImage(transport,link,signal,ark.model) : await downloadMiniMaxImage(transport,link,signal)
      limit -= image.bytes.length
      if (limit < 0) break
      images.push(Buffer.from(image.bytes).toString('base64'))
    }
    return { images }
  }
}
