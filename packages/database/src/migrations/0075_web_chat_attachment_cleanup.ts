import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

/** 切换已保留的聊天附件存储键。 */
export const webChatAttachmentCleanup = {
  id: '0075_web_chat_attachment_cleanup',
  targets: ['postgres'],
  prerequisites: ['chat_attachments'],
  tables: ['chat_attachments'],
  createdObjects: [],
  build: () => [{ compile: () => CompiledQuery.raw(`UPDATE chat_attachments SET storage_key = user_id::text || '/.chat_attachments/' || substring(storage_key from length(user_id::text || '/.chat_staging/') + 1)
    WHERE split_part(storage_key, '/', 1) = user_id::text
      AND split_part(storage_key, '/', 2) = '.chat_staging'`) }],
} as const satisfies LogicalMigration
