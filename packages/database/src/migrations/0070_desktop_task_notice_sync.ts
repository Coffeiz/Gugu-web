import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const desktopTaskNoticeSync = {
  id: '0070_desktop_task_notice_sync',
  targets: ['sqlite'],
  prerequisites: ['site_notifications'],
  tables: ['desktop_task_notice_consent', 'desktop_task_notice_outbox'],
  triggers: ['desktop_task_notice_enqueue'],
  build: () => [
    { compile: () => CompiledQuery.raw(`CREATE TABLE desktop_task_notice_consent (
      owner TEXT PRIMARY KEY NOT NULL, account TEXT NOT NULL
    )`) },
    { compile: () => CompiledQuery.raw(`CREATE TABLE desktop_task_notice_outbox (
      sequence INTEGER PRIMARY KEY AUTOINCREMENT, mutation_id TEXT NOT NULL UNIQUE,
      owner TEXT NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
    )`) },
    { compile: () => CompiledQuery.raw(`CREATE TRIGGER desktop_task_notice_enqueue AFTER INSERT ON site_notifications
      WHEN NEW.created_by='scheduled_task' AND NEW.persist=TRUE AND
        EXISTS (SELECT 1 FROM desktop_task_notice_consent WHERE owner=NEW.target)
      BEGIN
        INSERT INTO desktop_task_notice_outbox (mutation_id,owner,title,content,created_at)
        VALUES (lower(hex(randomblob(16))),NEW.target,NEW.title,substr(NEW.content,1,16384),NEW.created_at);
      END`) },
  ],
} as const satisfies LogicalMigration
