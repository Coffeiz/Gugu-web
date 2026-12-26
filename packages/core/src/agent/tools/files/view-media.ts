import { ProviderError } from '@gugu/model-gateway/providers/errors'
import { MediaFileSizeError, readMediaFile } from './media-file.js'
import { createHash, randomUUID } from 'node:crypto'
import { imageSize } from 'image-size'
import type { FileHandle } from 'node:fs/promises'
import { z } from 'zod'
import type { HistoryIdentity, Json, MessageEntry, RunIdentity, ToolCall, ToolResult } from '../../models.js'
import { stableJson } from '../../context/history/canonical-history.js'
import type { ContextReferenceCodec } from '../../ports.js'
import type { ProviderHttpResponse } from '@gugu/model-gateway/providers/contracts'
import type { ToolDefinition, ToolScope } from '../contracts.js'
import { prepareProviderVideo, supportsMiniMaxVideoUpload, VideoMediaError } from '@gugu/model-gateway/providers/video'
import { MIMO_AUDIO_NATIVE_EXTS } from '@gugu/model-gateway/providers/mimo/media'
import { adapterFor } from '@gugu/model-gateway/providers/registry'
import type { ProviderConfig } from '@gugu/model-gateway/providers/contracts'
import type { VendorMediaDependencies } from '@gugu/model-gateway/providers/media'

const maxBytes = 4 * 1024 * 1024
const maxMediaBytes = 90 * 1024 * 1024
const maxAudioBytes = 25 * 1024 * 1024
const maxPixels = 16_000_000
const ttl = 10 * 60_000
const mediaTypes = new Map([['jpg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'], ['gif', 'image/gif']])
const pathSchema = z.object({ path: z.string().trim().min(1).max(2048) }).strict()
const urlSchema = z.object({ url: z.url({ protocol: /^https?$/u }).max(2048).refine(value => {
    const url = new URL(value)
    return !url.username && !url.password
  }) }).strict()
const baseSchema = z.union([pathSchema, urlSchema])

const attachmentSchema = z.object({ attach_id: z.string().regex(/^(?:[0-9a-f]{16}|[0-9a-f]{32})$/u) }).strict()

type MediaEntry = { scope: string; image?: { ownerId: string; sessionId: string; source: { attachId: string } | { path: string } }; block: Json; digest: string; size: number; expires: number }
const media = new Map<string, MediaEntry>()
const scopeKey = (identity: RunIdentity) => JSON.stringify([identity.ownerId, identity.sessionId, identity.runId])
const hash = (data: string) => createHash('sha256').update(data).digest('hex')

function remember(scope: string, block: Json, image?: MediaEntry['image']): string {
  const id = randomUUID()
  const encoded = stableJson(block)
  for (const [key, item] of media) if (item.expires <= Date.now()) media.delete(key)
  let retained = [...media.values()].reduce((total, item) => total + item.size, 0)
  for (const [key, item] of media) {
    if (media.size < 16 && retained + encoded.length <= 128 * 1024 * 1024) break
    retained -= item.size
    media.delete(key)
  }
  media.set(id, { scope, image, block, digest: hash(encoded), size: encoded.length, expires: Date.now() + ttl })
  return id
}

/** 历史工具图片每个 Run 重新校验，检查点和聊天记录只保存引用。 */
export function withViewMediaReferences(base: ContextReferenceCodec,
  readImage?: (identity: RunIdentity, attachId: string, signal?: AbortSignal) => Promise<{ bytes: Uint8Array; mime: string } | null>,
  readPath?: (identity: RunIdentity, path: string, signal?: AbortSignal) => Promise<{ bytes: Uint8Array; mime: string } | null>,
): ContextReferenceCodec {
  let replayScope: string | undefined
  let verified = new WeakSet<MediaEntry>()
  let pending = new WeakMap<MediaEntry, Map<AbortSignal | undefined, Promise<boolean>>>()

  async function verifyImage(entry: MediaEntry, source: NonNullable<MediaEntry['image']>['source'], identity: RunIdentity, signal?: AbortSignal) {
    try {
      const image = 'attachId' in source ? await readImage?.(identity, source.attachId, signal)
        : await readPath?.(identity, source.path, signal)
      signal?.throwIfAborted()
      if (!image || image.bytes.byteLength > maxBytes) return false
      const block = { type: 'image', source: { type: 'base64', media_type: image.mime, data: Buffer.from(image.bytes).toString('base64') } }
      return hash(stableJson(block)) === entry.digest
    } catch {
      signal?.throwIfAborted()
      return false
    }
  }

  async function restoreImages(value: Json, identity: RunIdentity, signal?: AbortSignal): Promise<Json> {
    if (Array.isArray(value)) {
      const result: Json[] = []
      for (const item of value) result.push(await restoreImages(item, identity, signal))
      return result
    }
    if (!value || typeof value !== 'object' || value.type === 'tool-schema') return value
    if (value.type === 'view-media-ref' && typeof value.id === 'string') {
      const entry = media.get(value.id)
      const source = entry?.image
      const scope = scopeKey(identity)
      if (entry && entry.expires > Date.now() && entry.scope !== scope
        && source?.ownerId === identity.ownerId && source.sessionId === identity.sessionId) {
        signal?.throwIfAborted()
        if (replayScope !== scope) {
          replayScope = scope
          verified = new WeakSet()
          pending = new WeakMap()
        }
        const runVerified = verified
        if (runVerified.has(entry)) return entry.block
        const reads = pending.get(entry) ?? new Map()
        pending.set(entry, reads)
        let read = reads.get(signal)
        if (!read) {
          read = verifyImage(entry, source.source, identity, signal).finally(() => reads.delete(signal))
          reads.set(signal, read)
        }
        const valid = await read
        signal?.throwIfAborted()
        if (valid && entry.expires > Date.now() && media.get(value.id) === entry) {
          runVerified.add(entry)
          return entry.block
        }
      }
      return convert(value, scope, true)
    }
    const result: Record<string, Json> = {}
    for (const [key, item] of Object.entries(value)) result[key] = await restoreImages(item, identity, signal)
    return result
  }
  function convert(value: Json, scope: string, hydrate: boolean): Json {
    if (Array.isArray(value)) return value.map(item => convert(item, scope, hydrate))
    if (!value || typeof value !== 'object') return value
    if (hydrate && value.type === 'view-media-ref' && typeof value.id === 'string') {
      const item = media.get(value.id)
      return item?.scope === scope && item.expires > Date.now()
        ? item.block : { type: 'text', text: '媒体已过期，请重新调用 view_media。' }
    }
    if (!hydrate && ['image', 'input_audio', 'video', 'video_url'].includes(String(value.type))) {
      const digest = hash(stableJson(value))
      for (const [id, item] of media)
        if (item.scope === scope && item.digest === digest)
          return { type: 'view-media-ref', id }
    }
    if (value.type === 'tool-schema') return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, convert(item, scope, hydrate)]))
  }
  const project = (entry: MessageEntry, identity: HistoryIdentity) => 'runId' in identity
    ? { ...entry, message: { ...entry.message, content: convert(entry.message.content, scopeKey(identity as RunIdentity), false) } }
    : entry
  return {
    ...(base.dehydrateBatch && { dehydrateBatch(entries, identity, signal, timing) {
      return base.dehydrateBatch!(entries.map(entry => project(entry, identity)), identity, signal, timing)
    } }),
    async hydrate(entry, identity, signal) {
      const message = await base.hydrate(entry, identity, signal)
      return 'runId' in identity ? { ...message, content: await restoreImages(message.content, identity as RunIdentity, signal) } : message
    },
    dehydrate(entry, identity, signal) { return base.dehydrate(project(entry, identity), identity, signal) },
  }
}

type OpenedMediaFile = { handle: FileHandle; size: number; name?: string; previewReference?: string; previewPath?: string }

const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp'])
const extensionOf = (name: string) => /\.([a-z0-9]+)$/iu.exec(name)?.[1]?.toLowerCase() ?? ''

const formats = new Map([
  ['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['flac', 'audio/flac'], ['ogg', 'audio/ogg'],
  ['opus', 'audio/ogg'], ['m4a', 'audio/mp4'], ['aac', 'audio/aac'], ['amr', 'audio/amr'], ['silk', 'audio/silk'],
  ['mp4', 'video/mp4'], ['mov', 'video/quicktime'], ['m4v', 'video/x-m4v'], ['webm', 'video/webm'],
  ['mkv', 'video/x-matroska'], ['avi', 'video/x-msvideo'], ['wmv', 'video/x-ms-wmv'],
  ['flv', 'video/x-flv'], ['mpeg', 'video/mpeg'], ['mpg', 'video/mpeg'], ['ts', 'video/mp2t'],
])

export interface ViewMediaPorts {
  model?(identity: RunIdentity, signal: AbortSignal): Promise<ProviderConfig | null>
  video?<T>(config: ProviderConfig, run: (deps: VendorMediaDependencies) => Promise<T>): Promise<T>
  streamMiniMaxVideo?: boolean
  transcribe?(identity: RunIdentity, input: { bytes: Uint8Array; mime: string; ext: string }, signal: AbortSignal): Promise<string | null>
}

function byteLimit(name: string, mime?: string) {
  const extension = extensionOf(name)
  const declared = formats.get(extension) ?? mime
  if (imageExtensions.has(extension) || declared?.startsWith('image/')) return maxBytes
  return declared?.startsWith('audio/') ? maxAudioBytes : maxMediaBytes
}

/** 始终读取原始字节，避免预览缩放改变 Provider 缓存前缀。 */
export async function readViewMediaImage(file: OpenedMediaFile, signal: AbortSignal) {
  if (file.size > maxBytes) { await file.handle.close(); return null }
  const bytes = await readMediaFile(file, byteLimit(file.name ?? ''), signal)
  const { type, width, height } = imageSize(bytes)
  const mime = type && mediaTypes.get(type)
  return mime && width && height && width * height <= maxPixels ? { bytes, mime } : null
}

async function readUrl(open: (url: string, signal: AbortSignal) => Promise<ProviderHttpResponse>, url: string, signal: AbortSignal, imagesOnly: boolean) {
  const response = await open(url, signal)
  try {
    if (response.status !== 200) throw Object.assign(new Error(`HTTP ${response.status}`), { httpStatus: response.status })
    const mime = response.headers['content-type']?.split(';')[0]?.trim().toLowerCase()
    const limit = imagesOnly ? maxBytes : byteLimit(new URL(url).pathname, mime)
    const declaredSize = Number(response.headers['content-length'])
    if (Number.isFinite(declaredSize) && declaredSize > limit) throw new MediaFileSizeError(declaredSize, limit)
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of response.body) {
      signal.throwIfAborted()
      size += chunk.byteLength
      if (size > limit) throw new MediaFileSizeError(size, limit)
      chunks.push(chunk)
    }
    return { bytes: Buffer.concat(chunks, size), mime }
  } finally { await response.cancel() }
}

/** 媒体读取、校验和引用生命周期由 Web 与 Desktop 共用；宿主只注入授权根与安全公网传输。 */
export function createViewMediaTool(options: ViewMediaPorts & {
  authorize(identity: RunIdentity, signal: AbortSignal): Promise<boolean>
  supportsImage(identity: RunIdentity, signal: AbortSignal): Promise<boolean>
  groupImagesOnly?: boolean
  requiresHostConfirmation?: boolean
  openPath(identity: RunIdentity, path: string, signal: AbortSignal, scope: ToolScope, call: ToolCall):
    Promise<OpenedMediaFile | Extract<ToolResult, { kind: 'waiting' }> | { error: string } | null>
  openAttachment?(identity: RunIdentity, attachId: string, signal: AbortSignal): Promise<OpenedMediaFile | null>
  open(url: string, signal: AbortSignal, useProxy?: boolean, identity?: RunIdentity): Promise<ProviderHttpResponse>
  /** 未预期失败只进宿主诊断日志，不暴露给模型；缺省时保持静默。 */
  report?(error: unknown, identity: RunIdentity): void
}): ToolDefinition {
  const error = (message: string) => ({
    kind: 'completed' as const, successful: false, mutated: false, executed: false, value: { error: message },
  })
  const supportsAttachments = !!options.openAttachment
  const sourceSchema = options.groupImagesOnly ? urlSchema : baseSchema
  const schema = supportsAttachments ? z.union([sourceSchema, attachmentSchema]) : sourceSchema
  const fields = [...(options.groupImagesOnly ? [] : ['path']), 'url', ...(supportsAttachments ? ['attach_id'] : [])]
  return {
    definition: { name: 'view_media', schema: { type: 'function', function: {
      name: 'view_media', description: options.groupImagesOnly
        ? '查看当前群聊中的图片附件（attach_id）或授权范围内的 HTTP(S) 图片直链（url）。'
        : '读取一份图片、视频或音频。已保存到文件库或工作区的媒体使用实际文件路径 path，授权范围内的 HTTP(S) 媒体直链使用 url。视频需要主模型支持，音频优先原生输入，否则使用配置的语音转写。'
        + (options.requiresHostConfirmation ? ' 桌面宿主机绝对路径需要会话文件访问授权，已添加的文件引用可直接读取。' : '')
        + (supportsAttachments ? ' 也可使用 attach_id 读取媒体附件。' : ''),
      parameters: { type: 'object', properties: {
        ...(!options.groupImagesOnly ? { path: { type: 'string', minLength: 1, maxLength: 2048, description: options.requiresHostConfirmation
          ? '会话文件路径或桌面可授权的实际绝对文件路径' : '会话沙箱中实际存在的媒体文件路径' } } : {}),
        url: { type: 'string', format: 'uri', minLength: 1, maxLength: 2048, description: '公网 HTTP(S) 媒体直链。桌面主会话和已验证的桌面 IM 主人也可直连 localhost 或局域网 IP。' },
        ...(supportsAttachments ? { attach_id: { type: 'string', pattern: '^(?:[0-9a-f]{16}|[0-9a-f]{32})$' } } : {}),
      }, oneOf: fields
        .map(field => ({ required: [field], maxProperties: 1 })), additionalProperties: false },
    } } },
    effect: 'read',
    ...(options.requiresHostConfirmation ? { requiresInteraction: true, confirmationReplay: true } : {}),
    validate: input => schema.safeParse(input),
    async execute(value, scope, call) {
      const { identity, signal } = scope
      const authorized = () => options.authorize(identity, signal)
      if (!await authorized()) return error('当前会话无权查看媒体')
      try {
        const input = value as z.infer<typeof schema>
        if (scope.resolution && !('path' in input)) return error('媒体目标或授权已变化，请重新发起操作')
        let preview: { previewReference?: string; previewPath?: string } | undefined
        const success = (mime: string, description: string, block?: Json, dimensions?: { width: number; height: number }) => ({
          kind: 'completed' as const, successful: true, mutated: false, value: { mime, ...dimensions, ...(dimensions && preview) },
          modelValue: [{ type: 'text', text: description }, ...(block ? [{ type: 'view-media-ref', id: remember(scopeKey(identity), block,
            mime.startsWith('image/') && ('attach_id' in input || 'path' in input)
              ? { ownerId: identity.ownerId, sessionId: identity.sessionId,
                source: 'attach_id' in input ? { attachId: input.attach_id } : { path: input.path } } : undefined) }] : [])],
        })
        async function prepareVideo(config: ProviderConfig, source: import('@gugu/model-gateway/providers/media').VendorMediaSource) {
          if (!options.video) return error('当前主模型未开启受支持的视频输入')
          const selected = { ...config, base_url: config.base_url?.trim() || adapterFor(config).baseUrl(config) }
          const block = await options.video(selected, deps => prepareProviderVideo(source, selected, {
            ...deps,
            ...(deps.uploadVideo && { async uploadVideo(payload, model, uploadSignal) {
              if (!await authorized()) throw new VideoMediaError('upload')
              return deps.uploadVideo!(payload, model, uploadSignal)
            } }),
            transport: { async request(request, requestSignal) {
              if (!await authorized()) throw new VideoMediaError('upload')
              return deps.transport.request(request, requestSignal)
            } },
          }, signal))
          if (!await authorized()) return error('媒体查看权限已变化')
          return success(source.mime, '视频已读取', block)
        }
        async function streamLocalVideo(file: OpenedMediaFile, name: string) {
          const ext = extensionOf(name)
          const mime = formats.get(ext)
          if (!options.streamMiniMaxVideo || !mime?.startsWith('video/')) return null
          let useStream = false
          try {
            const config = await options.model?.(identity, signal)
            if (!config || !supportsMiniMaxVideoUpload(config)) return null
            useStream = true
            return await prepareVideo(config, {
              name: 'media.' + ext, mime, size: file.size,
              stream: () => file.handle.createReadStream({ start: 0, end: file.size - 1, autoClose: false }),
            })
          } catch (error) {
            useStream = true
            throw error
          } finally {
            if (useStream) await file.handle.close()
          }
        }
        let bytes: Buffer
        let name = ''
        let mimeHint: string | undefined
        if ('attach_id' in input) {
          const file = await options.openAttachment?.(identity, input.attach_id, signal)
          if (!file) return error('没有找到可访问的媒体附件')
          name = file.name ?? ''
          if (options.groupImagesOnly && file.size > maxBytes) {
            await file.handle.close()
            return error('图片超过查看工具的大小限制')
          }
          const streamed = options.groupImagesOnly ? null : await streamLocalVideo(file, name)
          if (streamed) return streamed
          bytes = await readMediaFile(file, byteLimit(name), signal)
        } else if ('path' in input) {
          if (options.groupImagesOnly) return error('群聊只支持图片附件和公网图片链接')
          const file = await options.openPath(identity, input.path, signal, scope, call)
          if (!file) return error(input.path.startsWith('/references/')
            ? '找不到这个媒体引用，请重新拖入原文件后再试'
            : '无法从会话工作区读取该媒体文件，请检查路径，或重新添加文件引用')
          if ('kind' in file) return file
          if ('error' in file) return error(file.error)
          if (file.previewReference) preview = { previewReference: file.previewReference }
          else if (file.previewPath && file.previewPath !== input.path) preview = { previewPath: file.previewPath }
          name = file.name ?? input.path
          const streamed = await streamLocalVideo(file, name)
          if (streamed) return streamed
          bytes = await readMediaFile(file, byteLimit(name), signal)
        } else {
          name = new URL(input.url).pathname
          if (imageExtensions.has(extensionOf(name)) && !await options.supportsImage(identity, signal))
            return error('当前模型不支持图片输入')
          const response = await readUrl((url, active) => options.open(url, active, undefined, identity), input.url, signal, options.groupImagesOnly === true)
          bytes = response.bytes
          mimeHint = response.mime
        }
        if (!await authorized()) return error('媒体查看权限已变化')
        const ext = extensionOf(name)
        const signature = bytes.toString('ascii', 0, 4)
        const detected = signature === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE' ? 'audio/wav'
          : signature === 'fLaC' ? 'audio/flac'
          : signature === 'OggS' ? 'audio/ogg'
          : signature.startsWith('ID3') ? 'audio/mpeg' : undefined
        const declared = detected ?? formats.get(ext) ?? (imageExtensions.has(ext) ? undefined : mimeHint)
        if (!options.groupImagesOnly && declared?.startsWith('video/')) {
          const config = await options.model?.(identity, signal)
          if (!config) return error('当前主模型未开启受支持的视频输入')
          return await prepareVideo(config, { name: `media.${ext || 'mp4'}`, mime: declared, size: bytes.length, bytes })
        }
        if (!options.groupImagesOnly && declared?.startsWith('audio/')) {
          if (bytes.length > maxAudioBytes) return error('音频超过查看工具的大小限制')
          const config = await options.model?.(identity, signal)
          const policy = config && adapterFor(config)
          const protocol = config && policy && policy.protocol(config)
          const format = declared === 'audio/mpeg' ? 'mp3' : declared === 'audio/mp4' ? 'm4a' : declared.split('/')[1]!
          const allowedFormats = config && policy && protocol === 'responses' ? policy.responsesInputCapabilities(config).audio_formats
            : policy && policy.name === 'mimo' ? MIMO_AUDIO_NATIVE_EXTS : ['mp3', 'wav']
          if (config && policy && (protocol === 'openai' || protocol === 'responses') &&
            (config.capability_overrides?.audio ?? config.audio) === true &&
            (config.capability_overrides?.audio ?? policy.capabilities(config).audio) === true &&
            allowedFormats.includes(format)) {
            if (!await authorized()) return error('媒体查看权限已变化')
            return success(declared, '音频已读取', { type: 'input_audio', input_audio: {
              format, data: `data:${declared};base64,${bytes.toString('base64')}`,
            } })
          }
          let transcript: string | null | undefined
          try {
            transcript = await options.transcribe?.(identity, { bytes, mime: declared, ext: format }, signal)
          } catch (transcribeError) {
            signal.throwIfAborted()
            try { options.report?.(transcribeError, identity) } catch { /* 诊断不影响工具结果。 */ }
            // 仅透传明确安全的 CoreError 文案，避免把本地临时路径等底层异常暴露给模型上下文。
            const isCoreError = transcribeError instanceof Error && transcribeError.name === 'CoreError'
            const detail = isCoreError ? transcribeError.message.trim() : ''
            return error(detail
              ? `音频转写失败：${detail}`
              : '音频转写失败，请检查语音转写模型配置和音频格式')
          }
          if (!await authorized()) return error('媒体查看权限已变化')
          if (!transcript?.trim()) return error('音频转写未返回文本，请检查语音转写模型配置和音频格式')
          return success(declared, `音频转写：${transcript}`)
        }
        if (!await options.supportsImage(identity, signal)) return error('当前模型不支持图片输入')
        if (bytes.length > maxBytes) {
          const mb = (value: number) => `${(value / (1024 * 1024)).toFixed(1)} MB`
          return error(`图片超过查看工具的 ${mb(maxBytes)} 大小上限（当前 ${mb(bytes.length)}），请压缩或缩放后再查看`)
        }
        const { type, width, height } = imageSize(bytes)
        const mime = type && mediaTypes.get(type)
        if (!mime || !width || !height || width * height > maxPixels) return error('图片格式或尺寸不受支持')
        if (!await options.authorize(identity, signal)) return error('媒体查看权限已变化')
        signal.throwIfAborted()
        return success(mime, `图片尺寸：${width} × ${height}`, {
          type: 'image', source: { type: 'base64', media_type: mime, data: bytes.toString('base64') },
        }, { width, height })
      } catch (failure) {
        signal.throwIfAborted()
        if (failure instanceof ProviderError && failure.code === 'input_rejected') return error('媒体地址或请求未通过网络访问校验，请使用可访问的直链、已授权文件或附件')
        if (failure instanceof MediaFileSizeError) return error(`${failure.message}，请压缩或缩放后再查看`)
        if (failure instanceof VideoMediaError) return error(failure.message)
        try { options.report?.(failure, identity) } catch { /* 诊断不影响工具结果。 */ }
        const status = (failure as { httpStatus?: number } | null)?.httpStatus
        return error(status ? `媒体站点返回 HTTP ${status}，直链可能被拒绝访问` : '无法读取媒体，请检查来源、格式和大小')
      }
    },
  }
}
