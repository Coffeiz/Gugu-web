import { MAX_IMAGES_PER_REQUEST } from '../context/history/image-replay.js'

export interface FittedImageFile {
  readonly handle: {
    stat(): Promise<{
      isFile(): boolean
      size: number
      dev: number
      ino: number
      mtimeMs: number
      ctimeMs: number
    }>
    readFile(options: { signal: AbortSignal }): Promise<Uint8Array>
    close(): Promise<void>
  }
}

export interface FittedImageValue {
  readonly bytes: Uint8Array
  readonly mime: string
}

/**
 * 桌面端与 Web Host 共用的历史/当前轮图片安全读取与缩放缓存：
 * 按文件 stat 指纹（dev/ino/size/mtimeMs/ctimeMs）复用已缩放结果，避免跨轮重复缩放导致字节波动。
 * 缓存容量默认对齐 MAX_IMAGES_PER_REQUEST（20），使用简单 LRU 淘汰。
 */
export function createFittedImageCache<T extends FittedImageValue = FittedImageValue>(
  maxEntries = MAX_IMAGES_PER_REQUEST,
) {
  const limit = Math.max(1, Math.floor(maxEntries))
  const entries = new Map<string, { stamp: string; image: T }>()

  return {
    async readAndFit(input: {
      key: string
      expectedSize: number
      open: () => Promise<FittedImageFile | null>
      fit: (bytes: Buffer, signal: AbortSignal) => Promise<T | null>
      signal: AbortSignal
    }): Promise<T | null> {
      const opened = await input.open()
      if (!opened) return null
      let bytes: Uint8Array
      let stamp: string
      try {
        const info = await opened.handle.stat()
        if (!info.isFile() || info.size !== input.expectedSize) return null
        stamp = [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')
        const cached = entries.get(input.key)
        if (cached?.stamp === stamp) {
          entries.delete(input.key)
          entries.set(input.key, cached)
          return cached.image
        }
        bytes = await opened.handle.readFile({ signal: input.signal })
        if (bytes.byteLength !== input.expectedSize) return null
      } finally {
        await opened.handle.close()
      }
      const image = await input.fit(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), input.signal)
      if (image) {
        if (entries.has(input.key)) entries.delete(input.key)
        else if (entries.size >= limit) {
          const oldest = entries.keys().next().value
          if (oldest !== undefined) entries.delete(oldest)
        }
        entries.set(input.key, { stamp, image })
      }
      return image
    },
  }
}
