import { uploadCloudObject } from './object-media.js'
import { cloudVideoUploadUrl } from '#core-source/runtime/desktop-model-transport.js'
import { requestJson } from '#core-source/agent/providers/http.js'
import { MINIMAX_M3_MEDIA_LIMITS } from '#core-source/agent/providers/minimax/media.js'
import type { ContextReferenceCodec } from '#core-source/agent/ports.js'
import type { CurrentTurnAttachment } from '#core-source/agent/attachments/current-turn.js'
import type { Block, HistoryIdentity, Json, MessageEntry, RunIdentity } from '#core-source/agent/models.js'
import type { ProviderConfig, ProviderTransport, ProviderTransportFactory } from '#core-source/agent/providers/contracts.js'
import { VendorMediaError, type VendorMediaDependencies, type VendorMediaSource } from '#core-source/agent/providers/media.js'
import { adapterFor } from '#core-source/agent/providers/registry.js'
import { MIMO_AUDIO_NATIVE_EXTS } from '#core-source/agent/providers/mimo/media.js'
import { prepareProviderVideo, supportsMiniMaxVideoUpload, VideoMediaError } from '#core-source/agent/providers/video.js'
import { openLocalFile } from '@gugu/fs/node'

const maxInlineBytes = 4 * 1024 * 1024
const mimeTypes = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp'], ['gif', 'image/gif'],
  ['mp3', 'audio/mpeg'], ['wav', 'audio/wav'], ['flac', 'audio/flac'], ['m4a', 'audio/mp4'], ['ogg', 'audio/ogg'],
  ['mp4', 'video/mp4'], ['avi', 'video/x-msvideo'], ['webm', 'video/webm'], ['mov', 'video/quicktime'], ['mkv', 'video/x-matroska'],
])

export async function uploadCloudVideo(source: VendorMediaSource, config: ProviderConfig, presetId: string,
  transport: ProviderTransport, digest: VendorMediaDependencies['digest'], signal: AbortSignal) {
  if (!supportsMiniMaxVideoUpload(config) || !config.base_url) throw new VideoMediaError('unsupported')
  const body = source.bytes ?? source.stream?.()
  if (!body) throw new VideoMediaError('upload')
  const result = await requestJson({ transport, digest }, {
    url: cloudVideoUploadUrl(config.base_url, presetId), method: 'POST', timeoutMs: 180_000,
    headers: { 'content-type': source.mime, 'x-gugu-video-bytes': String(source.size) }, body,
  }, signal)
  const file = result.file_id
  if (typeof file !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(file))
    throw new VideoMediaError('upload')
  return file
}

export function usesCloudMediaUrl(config: ProviderConfig, kind: 'image' | 'video') {
  return config[kind] === true && Array.isArray(config.cloud_url_media) && config.cloud_url_media.includes(kind)
}

export function cloudAttachmentReferences(files: readonly CurrentTurnAttachment[], objectImages = false): Block[] {
  return files.filter(file => (objectImages && file.kind === 'image') || file.kind === 'audio' || file.kind === 'video' || file.kind === 'voice' && !file.transcript?.trim())
    .map(file => ({ type: 'attachment_ref', kind: file.kind === 'video' ? 'cloud-video' : file.kind === 'image' ? 'cloud-image' : 'cloud-audio', attach_id: file.attach_id }))
}

export function createCloudAttachmentCodec(
  base: ContextReferenceCodec, config: ProviderConfig, transportFactory: ProviderTransportFactory,
  videoPorts: Pick<VendorMediaDependencies, 'probeVideo' | 'transcodeVideo'>,
  resolve: (identity: RunIdentity, id: string, signal: AbortSignal) => Promise<{
    root: string; relativePath: string; size_bytes: number; kind: string; extension: string
  } | null>,
  digest: VendorMediaDependencies['digest'], presetId?: string,
): ContextReferenceCodec {
  const policy = adapterFor(config)
  const protocol = policy.protocol(config)
  const audioFormats = protocol === 'responses' ? policy.responsesInputCapabilities(config).audio_formats
    : policy.name === 'mimo' ? MIMO_AUDIO_NATIVE_EXTS : ['mp3', 'wav']
  const uploadedByAttachment = new Map<string, Block>()
  const miniMaxUpload = Boolean(presetId && supportsMiniMaxVideoUpload(config))
  const referenceByMedia = new Map<string, Json>()
  const key = (identity: HistoryIdentity, media: Json) => digest([identity.ownerId, identity.sessionId,
    'runId' in identity ? identity.runId : null, media])
  function project(entry: MessageEntry, identity: HistoryIdentity): MessageEntry {
    const { message } = entry
    if (message.role !== 'user' || !Array.isArray(message.content)) return entry
    return { ...entry, message: { ...message, content: message.content.map(part => {
      if (!part || typeof part !== 'object' || Array.isArray(part) ||
          !['image', 'input_audio', 'video', 'video_url'].includes(String(part.type))) return part
      return referenceByMedia.get(key(identity, part)) ?? part
    }) } }
  }
  return {
    ...(base.dehydrateBatch && { dehydrateBatch(entries, identity, signal, timing) {
      return base.dehydrateBatch!(entries.map(entry => project(entry, identity)), identity, signal, timing)
    } }),
    dehydrate(entry, identity, signal) {
      return base.dehydrate(project(entry, identity), identity, signal)
    },
    async hydrate(entry, identity, signal = new AbortController().signal) {
      const message = await base.hydrate(entry, identity, signal)
      if (message.role !== 'user' || !('runId' in identity) || typeof identity.runId !== 'string' || !Array.isArray(message.content)) return message
      const runIdentity = { ownerId: identity.ownerId, sessionId: identity.sessionId, runId: identity.runId }
      const content = []
      let remaining = maxInlineBytes
      for (const part of message.content) {
        if (!part || typeof part !== 'object' || Array.isArray(part) || part.type !== 'attachment_ref' ||
            (part.kind !== 'cloud-audio' && part.kind !== 'cloud-video' && part.kind !== 'cloud-image') || typeof part.attach_id !== 'string') {
          content.push(part)
          continue
        }
        const kind = part.kind === 'cloud-video' ? 'video' : part.kind === 'cloud-image' ? 'image' : 'audio'
        const video = kind === 'video'
        const label = kind === 'image' ? '图片' : video ? '视频' : '音频'
        const useObject = Boolean(presetId && kind !== 'audio' && usesCloudMediaUrl(config, kind))
        const note = (text: string) => ({ type: 'text', text: label + text })
        const file = await resolve(runIdentity, part.attach_id, signal)
        if (!file || (kind === 'audio' ? !['audio', 'voice'].includes(file.kind) : file.kind !== kind)) {
          content.push(note('附件不可用，未发送给云模型。'))
          continue
        }
        const ext = file.extension.toLowerCase().replace(/^\./, '')
        const mime = mimeTypes.get(ext)
        const enabled = useObject || (video ? config.video === true && ['openai', 'anthropic'].includes(protocol)
          : config.audio === true && ['openai', 'responses'].includes(protocol) && audioFormats.includes(ext))
        if (!enabled || !mime || !mime.startsWith(kind + '/')) {
          content.push(note('格式或模型能力不支持原生输入，可使用媒体工具查看。'))
          continue
        }
        const useUpload = video && miniMaxUpload && file.size_bytes > Number(MINIMAX_M3_MEDIA_LIMITS.base64_max)
        const limit = useObject ? kind === 'image' ? 10_000_000 : 512_000_000 : useUpload ? Number(MINIMAX_M3_MEDIA_LIMITS.video_source_max_bytes) : remaining
        if (file.size_bytes < 1 || file.size_bytes > limit) {
          content.push(note('超过本轮云模型媒体大小上限，未发送。'))
          continue
        }
        const cacheKey = digest([runIdentity, part.attach_id, file.size_bytes])
        const uploaded = (useUpload || useObject) && uploadedByAttachment.get(cacheKey)
        if (uploaded) {
          referenceByMedia.set(key(identity, uploaded), part)
          content.push(uploaded)
          continue
        }
        const opened = await openLocalFile(file.root, file.relativePath)
        if (!opened) { content.push(note('附件不可用，未发送给云模型。')); continue }
        try {
          if (useObject && presetId && kind !== 'audio') {
            if (opened.size !== file.size_bytes) {
              content.push(note('附件已变更，未发送给云模型。'))
              continue
            }
            try {
              const media = await uploadCloudObject(config, presetId, transportFactory, opened.handle, kind, mime, file.size_bytes, digest, signal)
              if (!await resolve(runIdentity, part.attach_id, signal)) throw new Error('附件已失效')
              uploadedByAttachment.set(cacheKey, media)
              referenceByMedia.set(key(identity, media), part)
              content.push(media)
            } catch {
              signal.throwIfAborted()
              content.push(note('直传失败，未发送给云模型。'))
            }
            continue
          }
          if (useUpload && presetId) {
            if (opened.size !== file.size_bytes) {
              content.push(note('附件已变更，未发送给云模型。'))
              continue
            }
            const transport = transportFactory.snapshot(config).create()
            try {
              const media = await prepareProviderVideo({
                name: 'media.' + ext, mime, size: file.size_bytes,
                stream: () => opened.handle.createReadStream({ start: 0, end: file.size_bytes - 1, autoClose: false }),
              }, config, {
                ...videoPorts, transport, digest,
                uploadVideo: async (source, selected, uploadSignal) => {
                  if (!await resolve(runIdentity, part.attach_id as string, uploadSignal)) throw new VideoMediaError('upload')
                  return uploadCloudVideo(source, selected, presetId, transport, digest, uploadSignal)
                },
              }, signal)
              if (!await resolve(runIdentity, part.attach_id, signal)) throw new VideoMediaError('upload')
              uploadedByAttachment.set(cacheKey, media)
              referenceByMedia.set(key(identity, media), part)
              content.push(media)
            } catch (error) {
              signal.throwIfAborted()
              if (error instanceof VideoMediaError || error instanceof VendorMediaError)
                content.push(note(error.message.replace(/^视频/, '')))
              else content.push(note('上传失败，未发送给云模型。'))
            } finally { await transport.close() }
            continue
          }
          // 固定读取长度，避免文件增长突破本轮预算。
          const bytes = Buffer.alloc(file.size_bytes)
          let size = 0
          while (size < bytes.length) {
            signal.throwIfAborted()
            const { bytesRead } = await opened.handle.read(bytes, size, bytes.length - size, size)
            if (!bytesRead) break
            size += bytesRead
          }
          signal.throwIfAborted()
          if (opened.size !== bytes.length || size !== bytes.length || !await resolve(runIdentity, part.attach_id, signal)) {
            content.push(note('附件已变更，未发送给云模型。'))
            continue
          }
          let media: Block
          if (video) {
            const transport = transportFactory.snapshot(config).create()
            try {
              media = await prepareProviderVideo({ name: 'media.' + ext, bytes, mime, size: bytes.length }, config, {
                probeVideo: videoPorts.probeVideo,
                async transcodeVideo(source, profile, transcodeSignal) {
                  const output = await videoPorts.transcodeVideo?.(source, profile, transcodeSignal)
                  if (output && output.size > bytes.length) throw new VideoMediaError('size')
                  return output ?? null
                },
                transport, digest, uploadVideo: async () => { throw new VideoMediaError('size') },
              }, signal)
            } catch (error) {
              if (!(error instanceof VideoMediaError) && !(error instanceof VendorMediaError)) throw error
              content.push(note(error.message.replace(/^视频/, '')))
              continue
            } finally { await transport.close() }
          } else media = { type: 'input_audio', input_audio: { format: ext, data: `data:${mime};base64,${bytes.toString('base64')}` } }
          referenceByMedia.set(key(identity, media), part)
          content.push(media)
          remaining -= bytes.length
        } finally { await opened.handle.close() }
      }
      return { ...message, content }
    },
  }
}
