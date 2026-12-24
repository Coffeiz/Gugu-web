export type ReadableMediaFile = {
  size: number
  handle: {
    read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<{ bytesRead: number }>
    close(): Promise<void>
  }
}

export class MediaFileSizeError extends Error {
  constructor(readonly actualBytes: number, readonly limitBytes: number) {
    const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    super(`媒体文件超过 ${formatMb(limitBytes)} 大小上限（当前 ${formatMb(actualBytes)}）`)
    this.name = 'MediaFileSizeError'
  }
}

/** 读取已授权文件的原始字节，并检测读取过程中大小变化。 */
export async function readMediaFile(file: ReadableMediaFile, limit: number, signal: AbortSignal) {
  try {
    if (!Number.isSafeInteger(file.size) || file.size < 1) throw new Error('媒体文件大小无效')
    if (file.size > limit) throw new MediaFileSizeError(file.size, limit)
    signal.throwIfAborted()
    const bytes = Buffer.alloc(file.size + 1)
    let size = 0
    while (size < bytes.length) {
      signal.throwIfAborted()
      const { bytesRead } = await file.handle.read(bytes, size, bytes.length - size, size)
      if (!bytesRead) break
      size += bytesRead
    }
    if (size !== file.size) throw new Error('媒体文件在读取时发生变化')
    return bytes.subarray(0, size)
  } finally { await file.handle.close() }
}
