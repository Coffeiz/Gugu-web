import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const desktopProjectSyncDeleteTime = {
  id: '0067_desktop_project_sync_delete_time',
  targets: ['sqlite'],
  prerequisites: ['projects', 'desktop_project_sync'],
  triggers: ['desktop_project_sync_keep_delete_time'],
  build: () => [
    { compile: () => CompiledQuery.raw(`CREATE TRIGGER desktop_project_sync_keep_delete_time BEFORE DELETE ON projects
      WHEN OLD.deleted_at IS NOT NULL
      BEGIN
        UPDATE desktop_project_sync SET state_json = json_set(state_json,
          (SELECT '$.links."' || key || '".deletedAt' FROM json_each(state_json, '$.links')
            WHERE json_extract(value, '$.id') = OLD.id), OLD.deleted_at)
        WHERE user_id = OLD.user_id AND EXISTS (
          SELECT 1 FROM json_each(state_json, '$.links') WHERE json_extract(value, '$.id') = OLD.id
        );
      END`) },
  ],
} as const satisfies LogicalMigration
