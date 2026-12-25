import type { Pool, QueryResultRow } from 'pg'
import { createFittedImageCache, type HistoryImageReplayPort } from '@gugu/core/agent'
import { openLocalFile } from '@gugu/fs/node'
import { createImImageProcessor, IM_IMAGE_MAX_INPUT_BYTES } from '@gugu/gateway/media/image'
import { isOwnedFilePath } from '../../files/store.js'

type HistoryAttachmentRow = QueryResultRow & {
  attach_id: string
  user_id: string
  storage_key: string
  ext: string
  kind: string
  size: number | string
}

const ATTACH_ID_PATTERN = /^(?:[0-9a-f]{16}|[0-9a-f]{32})$/u
const SESSION_ID_PATTERN = /^[1-9]\d*$/u

/**
 * Web Host 历史图片回放端口：
 * 按 ownerId + sessionId 校验 Postgres chat_attachments 归属，文件读取与缩放缓存复用 Core 共享实现。
 */
export function createWebHistoryImageReplayPort(
  pool: Pick<Pool, 'query'>,
  storageRoot: string,
  imageProcessor = createImImageProcessor(),
): HistoryImageReplayPort {
  const fittedImages = createFittedImageCache<NonNullable<Awaited<ReturnType<typeof imageProcessor.fit>>>>()
  return {
    maxInputBytes: IM_IMAGE_MAX_INPUT_BYTES,
    async readImage(input, signal) {
      const abort = signal ?? new AbortController().signal
      abort.throwIfAborted()
      if (!ATTACH_ID_PATTERN.test(input.attachId) || !input.ownerId || !SESSION_ID_PATTERN.test(input.sessionId))
        return null
      const result = await pool.query<HistoryAttachmentRow>(
        `SELECT a.attach_id, a.user_id, a.storage_key, a.ext, a.kind, a.size
           FROM chat_attachments a
           JOIN agent_messages m ON m.id = a.message_id
           JOIN agent_sessions s ON s.id = m.session_id AND s.user_id = a.user_id
          WHERE a.attach_id = $1 AND a.user_id = $2 AND s.id = $3 AND a.state = 'attached'
          LIMIT 1`,
        [input.attachId, input.ownerId, input.sessionId],
      )
      abort.throwIfAborted()
      const row = result.rows[0]
      if (!row || String(row.user_id).toLowerCase() !== input.ownerId.toLowerCase()
        || row.attach_id !== input.attachId || String(row.kind || '').toLowerCase() !== 'image'
        || !isOwnedFilePath(input.ownerId, row.storage_key)) return null
      const sizeBytes = Number(row.size)
      if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0 || sizeBytes > IM_IMAGE_MAX_INPUT_BYTES
        || (input.expectedBytes !== undefined && sizeBytes !== input.expectedBytes)) return null
      return fittedImages.readAndFit({
        key: `${input.ownerId}:${input.sessionId}:${input.attachId}`,
        expectedSize: sizeBytes,
        open: () => openLocalFile(storageRoot, row.storage_key),
        fit: (bytes, abortSignal) => imageProcessor.fit({ bytes, ext: String(row.ext || '').toLowerCase() }, {}, abortSignal),
        signal: abort,
      })
    },
  }
}
