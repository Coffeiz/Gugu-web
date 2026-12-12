import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const desktopTaskNoticeFullContent = {
  id: '0071_desktop_task_notice_full_content',
  targets: ['sqlite'],
  prerequisites: ['desktop_task_notice_enqueue', 'desktop_task_notice_consent', 'desktop_task_notice_outbox'],
  triggers: ['desktop_task_notice_enqueue'],
  refreshSqliteDefinitions: ['0070_desktop_task_notice_sync'],
  build: () => [
    { compile: () => CompiledQuery.raw('DROP TRIGGER desktop_task_notice_enqueue') },
    { compile: () => CompiledQuery.raw(`CREATE TRIGGER desktop_task_notice_enqueue AFTER INSERT ON site_notifications
      WHEN NEW.created_by='scheduled_task' AND NEW.persist=TRUE AND
        EXISTS (SELECT 1 FROM desktop_task_notice_consent WHERE owner=NEW.target)
      BEGIN
        INSERT INTO desktop_task_notice_outbox (mutation_id,owner,title,content,created_at)
        VALUES (lower(hex(randomblob(16))),NEW.target,NEW.title,NEW.content,NEW.created_at);
      END`) },
  ],
} as const satisfies LogicalMigration
