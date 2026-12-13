import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

/** 保留附件记录并切换到统一目录。 */
export const desktopChatAttachmentDirectory = {
  id: '0074_desktop_chat_attachment_directory',
  targets: ['sqlite'],
  prerequisites: ['chat_attachments'],
  tables: ['chat_attachments'],
  indexes: ['ix_chat_attachments_owner_state', 'ix_chat_attachments_message'],
  triggers: ['validate_chat_attachments_owner_insert', 'validate_chat_attachments_owner_update'],
  build: () => [
    `ALTER TABLE chat_attachments RENAME TO chat_attachments_before_directory`,
    `CREATE TABLE chat_attachments (
      attach_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      message_id INTEGER REFERENCES conversation_messages(id) ON DELETE CASCADE,
      storage_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      ext TEXT NOT NULL,
      mime TEXT,
      kind TEXT NOT NULL,
      size INTEGER NOT NULL CHECK(size >= 0),
      duration REAL,
      img_width INTEGER,
      img_height INTEGER,
      state TEXT NOT NULL CHECK(state IN ('draft','attached')),
      extra TEXT,
      created_at TEXT NOT NULL,
      attached_at TEXT,
      PRIMARY KEY(user_id,attach_id),
      CHECK(length(attach_id)=32 AND attach_id NOT GLOB '*[^0-9a-f]*'),
      CHECK(storage_key='.chat_attachments/' || attach_id)
    )`,
    `INSERT INTO chat_attachments
      SELECT attach_id,user_id,message_id,'.chat_attachments/' || attach_id,name,ext,mime,kind,size,duration,
        img_width,img_height,state,extra,created_at,attached_at FROM chat_attachments_before_directory`,
    `DROP TABLE chat_attachments_before_directory`,
    `CREATE INDEX ix_chat_attachments_owner_state ON chat_attachments(user_id,state)`,
    `CREATE INDEX ix_chat_attachments_message ON chat_attachments(user_id,message_id)`,
    `CREATE TRIGGER validate_chat_attachments_owner_insert
      BEFORE INSERT ON chat_attachments
      WHEN NEW.user_id IS NOT (SELECT lower(replace(value,'-','')) FROM core_runtime_meta WHERE key='owner_id')
      BEGIN SELECT RAISE(ABORT, 'owner 不匹配'); END`,
    `CREATE TRIGGER validate_chat_attachments_owner_update
      BEFORE UPDATE OF user_id ON chat_attachments
      WHEN NEW.user_id IS NOT (SELECT lower(replace(value,'-','')) FROM core_runtime_meta WHERE key='owner_id')
      BEGIN SELECT RAISE(ABORT, 'owner 不匹配'); END`,
  ].map(statement => ({ compile: () => CompiledQuery.raw(statement) })),
} as const satisfies LogicalMigration
