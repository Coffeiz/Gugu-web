import type { ContextReferenceCodec } from '../../ports.js'
import type { Block, CanonicalMessage, HistoryIdentity, Json, PersistedHistoryRow } from '../../models.js'
import type { HistoryImageReplayPort } from '../../ports.js'
import type { ProviderConfig } from '@gugu/model-gateway/providers/contracts'
import { text_imageExtensions } from './ordering.js'

/** 每请求允许携带的图片块总数上限，与 MiniMax Code 的 DEFAULT_MAX_IMAGES_PER_REQUEST 对齐。 */
export const MAX_IMAGES_PER_REQUEST = 20

/** 切到不支持视觉的模型时替换图片块的占位文本。 */
export { MODEL_UNSUPPORTED_IMAGE_PLACEHOLDER } from '@gugu/model-gateway/projection'

const MISTRAL_OFFICIAL_MAX_IMAGES = 8
const ATTACH_ID_PATTERN = /^(?:[0-9a-f]{16}|[0-9a-f]{32})$/u

export function omittedImagePlaceholder(limit: number, attachId?: string): string {
  const scope = `本次请求只保留最近 ${limit} 张图片`
  return attachId
    ? `[较早图片未随本次请求发送：${scope}。原附件：attach_id=${attachId}]`
    : `[较早图片未随本次请求发送：${scope}。]`
}

export function unavailableImagePlaceholder(attachId: string): string {
  return `[图片未能重新载入：attach_id=${attachId}]`
}

function knownHostImageLimit(baseUrl: string | undefined): number | undefined {
  if (!baseUrl) return undefined
  try {
    const host = new URL(baseUrl).hostname.toLowerCase()
    if (host === 'api.mistral.ai' || host.endsWith('.mistral.ai')) return MISTRAL_OFFICIAL_MAX_IMAGES
  } catch { /* 非法或相对地址保持默认上限。 */ }
  return undefined
}

/** 计算当前请求的图片总数上限：取默认 20、模型声明值及已知官方主机限制的最小值。 */
export function resolveMaxImagesPerRequest(config?: Pick<ProviderConfig, 'base_url' | 'max_images_per_request'>): number {
  const raw = config?.max_images_per_request
  const declared = typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0 ? raw : undefined
  const hostLimit = knownHostImageLimit(config?.base_url)
  return Math.min(MAX_IMAGES_PER_REQUEST, declared ?? MAX_IMAGES_PER_REQUEST, hostLimit ?? MAX_IMAGES_PER_REQUEST)
}

/** 生成确定性的历史回放图片键：避免引入 node:crypto 破坏可移植边界，传入 digest 时使用宿主摘要，否则使用完整载荷键。 */
export function replayedImageKey(
  historyId: unknown,
  mime: string,
  base64Data: string,
  digest?: (value: unknown) => string,
): string {
  const id = typeof historyId === 'string' ? historyId : ''
  const fingerprint = digest ? digest(base64Data) : `${base64Data.length}:${base64Data}`
  return `${id}:${mime}:${fingerprint}`
}

export interface HistoryImageRef {
  readonly attachId: string
  readonly name?: string
  readonly size?: number
}

function metadataSize(value: unknown): number | undefined {
  const numeric = Number(value)
  return Number.isSafeInteger(numeric) && numeric > 0 ? numeric : undefined
}

/** 从持久化历史行提取合法的 image 附件引用（按原顺序去重）。 */
export function extractHistoryImageRefs(row: Pick<PersistedHistoryRow, 'role' | 'files'>): HistoryImageRef[] {
  if (row.role !== 'user' || !Array.isArray(row.files) || !row.files.length) return []
  const refs: HistoryImageRef[] = []
  const seen = new Set<string>()
  for (const raw of row.files) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const file = raw as Record<string, unknown>
    const attachId = typeof file.attach_id === 'string' ? file.attach_id : ''
    if (!ATTACH_ID_PATTERN.test(attachId) || seen.has(attachId)) continue
    const kind = String(file.kind ?? '').toLowerCase()
    const ext = String(file.ext ?? '').toLowerCase()
    if (kind !== 'image' && !text_imageExtensions.has(ext)) continue
    seen.add(attachId)
    const name = typeof file.name === 'string' && file.name.trim() ? file.name.trim() : undefined
    const size = metadataSize(file.size ?? file.size_bytes)
    refs.push({ attachId, ...(name ? { name } : {}), ...(size ? { size } : {}) })
  }
  return refs
}

export interface HistoryImageReplayStats {
  replayed: number
  omittedBudget: number
  unavailable: number
}

function isImageBlock(block: unknown): boolean {
  if (!block || typeof block !== 'object' || Array.isArray(block)) return false
  const type = (block as Record<string, unknown>).type
  return type === 'image' || type === 'image_url' || type === 'input_image'
}

export function countImageBlocks(content: Json | undefined): number {
  if (!Array.isArray(content)) return 0
  let count = 0
  for (const block of content) if (isImageBlock(block)) count++
  return count
}

/** 移除已成功回放图片的冗余 `[历史图片附件：…]` 文本提示，避免模型误判需要再调 view_media。 */
function stripReplayedImageNotices(text: string, replayedIds: ReadonlySet<string>): string {
  if (!replayedIds.size || !text.includes('[历史图片附件：')) return text
  return text.replace(/\[历史图片附件：([^\]]+)\]/gu, (_full, body: string) => {
    const kept = body.split('；').map(item => item.trim()).filter(item => {
      const match = /attach_id=([0-9a-f]{32}|[0-9a-f]{16})/u.exec(item)
      return !match || !replayedIds.has(match[1]!)
    })
    return kept.length ? `[历史图片附件：${kept.join('；')}]` : ''
  }).replace(/\n{3,}/gu, '\n\n').trimEnd()
}

function applyMessageImageReplay(
  message: CanonicalMessage,
  replayedBlocks: readonly Block[],
  replayedIds: ReadonlySet<string>,
  notices: readonly string[],
): CanonicalMessage {
  const baseParts: Json[] = typeof message.content === 'string'
    ? (message.content ? [{ type: 'text', text: message.content }] : [])
    : Array.isArray(message.content) ? [...message.content] : []
  const cleaned: Json[] = []
  for (const part of baseParts) {
    if (part && typeof part === 'object' && !Array.isArray(part) && part.type === 'text' && typeof part.text === 'string') {
      const text = stripReplayedImageNotices(part.text, replayedIds)
      if (text) cleaned.push({ ...part, text })
      continue
    }
    cleaned.push(part)
  }
  const appended: Json[] = [
    ...replayedBlocks,
    ...(notices.length ? [{ type: 'text', text: notices.join('\n') }] : []),
  ]
  if (!appended.length && cleaned.length === baseParts.length) return message
  return { ...message, content: [...cleaned, ...appended] }
}

/**
 * 仅在请求投影副本上按 attach_id 回放历史图片，永不修改持久层 canonical。
 * 按时间从新到旧填充剩余配额（maxImages - currentTurnImages）。
 */
export async function replayHistoricalImages(
  entries: readonly { row: PersistedHistoryRow; message: CanonicalMessage }[],
  options: {
    ownerId: string
    sessionId: string
    runId?: string
    port: HistoryImageReplayPort
    digest?: (value: unknown) => string
    maxImages?: number
    currentTurnImages?: number
    signal?: AbortSignal
  },
): Promise<{
  entries: { row: PersistedHistoryRow; message: CanonicalMessage }[]
  stats: HistoryImageReplayStats
  /** 仅用于 savePreparedContext 脱水时把本次回放的 image block 还原回稳定 attachment_ref。 */
  replayedIdsByDigest: Map<string, string[]>
}> {
  const limit = Math.max(0, Math.floor(options.maxImages ?? MAX_IMAGES_PER_REQUEST))
  let remaining = Math.max(0, limit - Math.max(0, Math.floor(options.currentTurnImages ?? 0)))
  const stats: HistoryImageReplayStats = { replayed: 0, omittedBudget: 0, unavailable: 0 }
  const replayedIdsByDigest = new Map<string, string[]>()
  const next = entries.map(entry => entry)

  for (let index = entries.length - 1; index >= 0; index--) {
    options.signal?.throwIfAborted()
    const entry = entries[index]!
    const refs = extractHistoryImageRefs(entry.row)
    if (!refs.length) continue
    // 跳过已经内联了图片块的消息，避免重复挂载。
    if (countImageBlocks(entry.message.content) > 0) continue

    const replayedBlocks: Block[] = []
    const replayedIds = new Set<string>()
    const notices: string[] = []
    // 同一消息内保持原顺序（从新到旧优先时，整条消息尾部先得名额）
    const outcomes: Array<{ ref: HistoryImageRef; block?: Block; notice?: string }> = new Array(refs.length)
    for (let r = refs.length - 1; r >= 0; r--) {
      options.signal?.throwIfAborted()
      const ref = refs[r]!
      if (remaining <= 0) {
        stats.omittedBudget++
        outcomes[r] = { ref, notice: omittedImagePlaceholder(limit, ref.attachId) }
        continue
      }
      if (options.port.maxInputBytes && ref.size && ref.size > options.port.maxInputBytes) {
        stats.unavailable++
        outcomes[r] = { ref, notice: unavailableImagePlaceholder(ref.attachId) }
        continue
      }
      let image: Awaited<ReturnType<HistoryImageReplayPort['readImage']>> = null
      try {
        image = await options.port.readImage({
          ownerId: options.ownerId,
          sessionId: options.sessionId,
          ...(options.runId !== undefined ? { runId: options.runId } : {}),
          attachId: ref.attachId,
          ...(ref.size ? { expectedBytes: ref.size } : {}),
        }, options.signal)
      } catch {
        options.signal?.throwIfAborted()
      }
      options.signal?.throwIfAborted()
      if (image?.bytes.byteLength && image.mime) {
        remaining--
        stats.replayed++
        const data = Buffer.from(image.bytes).toString('base64')
        const digestKey = replayedImageKey(entry.message._history_id, image.mime, data, options.digest)
        const list = replayedIdsByDigest.get(digestKey) ?? []
        list.push(ref.attachId)
        replayedIdsByDigest.set(digestKey, list)
        outcomes[r] = {
          ref,
          block: {
            type: 'image',
            source: {
              type: 'base64',
              media_type: image.mime,
              data,
            },
          },
        }
      } else {
        stats.unavailable++
        outcomes[r] = { ref, notice: unavailableImagePlaceholder(ref.attachId) }
      }
    }
    for (const outcome of outcomes) {
      if (outcome.block) {
        replayedBlocks.push(outcome.block)
        replayedIds.add(outcome.ref.attachId)
      } else if (outcome.notice) {
        notices.push(outcome.notice)
      }
    }
    next[index] = {
      row: entry.row,
      message: applyMessageImageReplay(entry.message, replayedBlocks, replayedIds, notices),
    }
  }
  return { entries: next, stats, replayedIdsByDigest }
}

/** 请求级图片数量兜底裁剪：仅修改临时请求副本，保留最新的 maxImages 张图片。 */
export function limitRequestImages(
  messages: readonly CanonicalMessage[],
  maxImages = MAX_IMAGES_PER_REQUEST,
): { messages: CanonicalMessage[]; omittedCount: number } {
  const limit = Math.max(0, Math.floor(maxImages))
  const positions: Array<{ msgIndex: number; blockIndex: number }> = []
  for (let m = 0; m < messages.length; m++) {
    const content = messages[m]!.content
    if (!Array.isArray(content)) continue
    for (let b = 0; b < content.length; b++) {
      if (isImageBlock(content[b])) positions.push({ msgIndex: m, blockIndex: b })
    }
  }
  if (positions.length <= limit) return { messages: [...messages], omittedCount: 0 }
  const omitted = new Set(positions.slice(0, positions.length - limit).map(p => `${p.msgIndex}:${p.blockIndex}`))
  const placeholder = omittedImagePlaceholder(limit)
  const result = messages.map((message, msgIndex) => {
    if (!Array.isArray(message.content)) return message
    let changed = false
    const content: Json[] = []
    for (let blockIndex = 0; blockIndex < message.content.length; blockIndex++) {
      const block = message.content[blockIndex]!
      if (!omitted.has(`${msgIndex}:${blockIndex}`)) {
        content.push(block)
        continue
      }
      changed = true
      const prev = content.at(-1)
      if (prev && typeof prev === 'object' && !Array.isArray(prev) && prev.type === 'text' && prev.text === placeholder) continue
      content.push({ type: 'text', text: placeholder })
    }
    return changed ? { ...message, content } : message
  })
  return { messages: result, omittedCount: omitted.size }
}

/**
 * 共享引用编解码包装：恢复请求时通过 HistoryImageReplayPort 把持久化的
 * `{ type: 'attachment_ref', kind: 'image', attach_id }` 重新水合为 base64 image block。
 * 确保 Web Host 与 Desktop 行为一致，避免脱水后无法再还原历史图片。
 */
export function withHistoryImageReferences(
  base: ContextReferenceCodec,
  replayImages: HistoryImageReplayPort | undefined,
): ContextReferenceCodec {
  if (!replayImages) return base
  return {
    dehydrate: base.dehydrate.bind(base),
    ...(base.dehydrateBatch ? { dehydrateBatch: base.dehydrateBatch.bind(base) } : {}),
    async hydrate(entry, identity: HistoryIdentity, signal?: AbortSignal) {
      const hydrated = await base.hydrate(entry, identity, signal)
      if (hydrated.role !== 'user' || !Array.isArray(hydrated.content)) return hydrated
      const runId = 'runId' in identity && typeof identity.runId === 'string' ? identity.runId : undefined
      let changed = false
      const content: Json[] = []
      for (const block of hydrated.content) {
        if (block && typeof block === 'object' && !Array.isArray(block)
          && block.type === 'attachment_ref' && block.kind === 'image'
          && typeof block.attach_id === 'string' && ATTACH_ID_PATTERN.test(block.attach_id)) {
          changed = true
          let image: Awaited<ReturnType<HistoryImageReplayPort['readImage']>> = null
          try {
            image = await replayImages.readImage({
              ownerId: identity.ownerId,
              sessionId: identity.sessionId,
              ...(runId !== undefined ? { runId } : {}),
              attachId: block.attach_id,
            }, signal)
          } catch {
            signal?.throwIfAborted()
          }
          signal?.throwIfAborted()
          content.push(image?.bytes.byteLength && image.mime
            ? {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: image.mime,
                  data: Buffer.from(image.bytes).toString('base64'),
                },
              }
            : { type: 'text', text: unavailableImagePlaceholder(block.attach_id) })
          continue
        }
        content.push(block)
      }
      return changed ? { ...hydrated, content } : hydrated
    },
  }
}
