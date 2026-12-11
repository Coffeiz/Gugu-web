import { createHash } from 'node:crypto'
import { z } from 'zod'
import { dataContext } from '../../../contracts/index.js'
import type { SqlDataRuntime } from '../../../data/runtime.js'
import type { Json, RunIdentity, ToolCall, ToolResult } from '../../models.js'
import {
  downloadMiniMaxImage, inspectGenerationImage, MAX_REFERENCE_IMAGE_BYTES, minimaxImageInput, prepareMiniMaxImageRequest,
  type GenerationImage, type ImageReference,
} from '../../providers/minimax/image-generation.js'
export { MINIMAX_IMAGE_MODEL, MINIMAX_IMAGE_ORIGIN, minimaxImageOrigin, minimaxImageInput, inspectGenerationImage, prepareMiniMaxImageRequest, downloadMiniMaxImage, MAX_REFERENCE_IMAGE_BYTES } from '../../providers/minimax/image-generation.js'
import type { ProviderTransport } from '../../providers/contracts.js'
import type { ToolDefinition, ToolScope } from '../contracts.js'
import { readMediaFile, type ReadableMediaFile } from '../files/media-file.js'
import type { ImSendFilePort } from '../files/send-file.js'

type Completed = Extract<ToolResult, { kind: 'completed' }>
type Waiting = Extract<ToolResult, { kind: 'waiting' }>
type Binding = { apiKey: string; baseUrl: string; version: string } | { managed: true; version: string; priceCny: string }
type Attachment = { attach_id: string; name: string; ext: string; kind: 'image'; size_bytes: number; img_width: number; img_height: number }
export type ImageGenerationPorts = {
  core: SqlDataRuntime
  authorize(identity: RunIdentity, signal: AbortSignal): Promise<boolean>
  binding(identity: RunIdentity, signal: AbortSignal): Promise<Binding | null>
  openReference(reference: ImageReference, scope: ToolScope, call: ToolCall): Promise<ReadableMediaFile | Waiting | { error: string } | null>
  confirm(scope: ToolScope, call: ToolCall, summary: { references: number; count: number; fingerprint: string }): Promise<true | Waiting | { error: string }>
  withTransport<T>(signal: AbortSignal, run: (transport: ProviderTransport) => Promise<T>): Promise<T>
  generateManaged?(version: string, requestId: string, args: unknown, references: readonly GenerationImage[], signal: AbortSignal): Promise<GenerationImage[]>
  store(identity: RunIdentity, image: GenerationImage, ordinal: number, signal: AbortSignal): Promise<Attachment>
  sendImAttachment?: ImSendFilePort['send']
}

function refused(error: string): Completed {
  return { kind: 'completed', executed: false, mutated: false, successful: false, value: { error } }
}

function operationId(method: string, identity: RunIdentity, roundId: string, call: ToolCall) {
  const hash = createHash('sha256').update(JSON.stringify([method, identity.ownerId, identity.sessionId, identity.runId, roundId, call.id])).digest('hex')
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

export function createImageGenerationTool(ports: ImageGenerationPorts, selected: Binding): ToolDefinition {
  const { $schema: _dialect, ...parameters } = z.toJSONSchema(minimaxImageInput, { io: 'input', target: 'draft-7' })
  const attempt = 'agent.generate_image.attempt'
  const outcome = 'agent.generate_image.outcome'
  const absent = new Error('生图结果尚未记录')
  const unknown: ToolResult = { kind: 'unknown' }

  async function readOutcome(identity: RunIdentity, roundId: string, call: ToolCall, args: unknown) {
    return (await ports.core.operationWithTransaction<Completed>(dataContext(identity.ownerId),
      operationId(outcome, identity, roundId, call), outcome, { args }, async () => { throw absent })).result
  }

  async function deliver(result: Completed, identity: RunIdentity, roundId: string, call: ToolCall, signal: AbortSignal): Promise<Completed> {
    const send = ports.sendImAttachment
    const value = result.value
    if (!send || !value || typeof value !== 'object' || Array.isArray(value) || !('media' in value) || !Array.isArray(value.media))
      return result
    const media = []
    for (const image of value.media as Array<{ attachmentId: string; fileName: string }>) {
      signal.throwIfAborted()
      const delivery = await send({ identity, roundId, toolCallId: call.id, attachId: image.attachmentId, signal })
        .catch(() => { signal.throwIfAborted(); return 'unknown' as const })
      media.push({ ...image, delivery })
    }
    return { ...result, value: { ...value, media } }
  }

  return {
    definition: { name: 'generate_image', schema: { type: 'function', function: {
      name: 'generate_image',
      description: '按文本生成图片，或用 reference_images 对参考图进行编辑。每项使用 path 或 attach_id，可混用并按顺序引用。提交后可能计费。'
        + '图片会作为会话附件自动交付，无需再调用 send_item。',
      parameters: parameters as Record<string, Json>,
    } } },
    effect: 'write',
    requiresInteraction: true,
    confirmationReplay: true,
    strictArrayFields: ['reference_images'],
    validate: input => minimaxImageInput.safeParse(input),
    async reconcile(input, identity, call) {
      const args = minimaxImageInput.safeParse(input)
      const signal = new AbortController().signal
      if (!args.success || !await ports.authorize(identity, signal)) return unknown
      try { return await deliver(await readOutcome(identity, identity.roundId, call, args.data), identity, identity.roundId, call, signal) }
      catch { return unknown }
    },
    async execute(input, scope, call) {
      const { identity, roundId, signal } = scope
      const args = minimaxImageInput.parse(input)
      const valid = async () => await ports.authorize(identity, signal)
        && (await ports.binding(identity, signal))?.version === selected.version
      if (!await valid()) return refused('当前生图配置或授权已变化，请重新发起')
      try { return await deliver(await readOutcome(identity, roundId, call, args), identity, roundId, call, signal) }
      catch (error) { if (error !== absent) return unknown }

      const images: GenerationImage[] = []
      let remaining = MAX_REFERENCE_IMAGE_BYTES
      let request
      try {
        for (const reference of args.reference_images ?? []) {
          const source = await ports.openReference(reference, scope, call)
          if (source && 'kind' in source) return source
          if (!source || 'error' in source) return refused('参考图不可访问，请检查文件或会话附件权限')
          const image = inspectGenerationImage(await readMediaFile(source, remaining, signal), true)
          images.push(image)
          remaining -= image.bytes.byteLength
        }
        if ('apiKey' in selected) request = await prepareMiniMaxImageRequest(args, images, selected.apiKey, selected.baseUrl)
      } catch {
        signal.throwIfAborted()
        return refused('参考图格式、尺寸或大小无效，未提交生图请求')
      }
      const fingerprint = createHash('sha256').update(selected.version)
      for (const image of images) fingerprint.update(createHash('sha256').update(image.bytes).digest())
      const confirmation = await ports.confirm(scope, call, {
        count: args.n ?? 1, references: images.length, fingerprint: fingerprint.digest('hex'),
      })
      if (confirmation !== true) return 'kind' in confirmation ? confirmation : refused(confirmation.error)
      if (!await valid()) return refused('当前生图配置或授权已变化，请重新发起')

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
            const attachments: Attachment[] = []
            for (const [index, image] of generated.entries()) {
              if (await ports.authorize(identity, signal)) attachments.push(await ports.store(identity, image, index + 1, signal))
            }
            return { kind: 'completed', successful: attachments.length > 0, mutated: attachments.length > 0,
              value: { status: attachments.length === (args.n ?? 1) ? 'completed' : attachments.length ? 'partial' : 'failed',
                succeeded: attachments.length, failed: (args.n ?? 1) - attachments.length,
                media: attachments.map(({ attach_id, name }) => ({ attachmentId: attach_id, fileName: name })) },
              ...(attachments.length ? { artifact: { kind: 'generated_images', files: attachments } } : {}),
            } satisfies Completed
          }
          const response = await request!(transport, signal).catch(() => {
            signal.throwIfAborted()
            return null
          })
          if (!response || (response.status === 'rejected' && (response.statusCode === 408 || response.statusCode >= 500)))
            return { kind: 'completed', successful: false, mutated: false,
              value: { status: 'unknown', error: '生图结果未知，MiniMax 可能仍在处理并计费。本次未自动重发。' } } satisfies Completed
          if (response.status === 'rejected') return {
            kind: 'completed', successful: false, mutated: false, value: { error: '生图供应商拒绝了本次请求' },
          } satisfies Completed
          const attachments: Attachment[] = []
          for (const [index, link] of response.links.entries()) {
            signal.throwIfAborted()
            if (!link || !await valid()) continue
            try {
              const image = await downloadMiniMaxImage(transport, link, signal)
              if (await valid()) attachments.push(await ports.store(identity, image, index + 1, signal))
            } catch { signal.throwIfAborted() }
          }
          return {
            kind: 'completed', successful: attachments.length > 0, mutated: attachments.length > 0,
            value: { status: attachments.length === response.links.length ? 'completed' : attachments.length ? 'partial' : 'failed',
              succeeded: attachments.length, failed: response.links.length - attachments.length,
              media: attachments.map(({ attach_id, name }) => ({ attachmentId: attach_id, fileName: name })) },
            ...(attachments.length ? { artifact: { kind: 'generated_images', files: attachments } } : {}),
          } satisfies Completed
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
