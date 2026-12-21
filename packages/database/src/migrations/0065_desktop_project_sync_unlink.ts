import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const desktopProjectSyncUnlink = {
  id: '0065_desktop_project_sync_unlink',
  targets: ['sqlite'],
  prerequisites: ['projects', 'desktop_project_sync'],
  triggers: ['desktop_project_sync_unlink_deleted'],
  build: () => [
    { compile: () => CompiledQuery.raw(`CREATE TRIGGER desktop_project_sync_unlink_deleted AFTER DELETE ON projects
      BEGIN
        UPDATE desktop_project_sync SET state_json = json_set(state_json, '$.conflictCopies',
          (SELECT json_group_array(value) FROM json_each(state_json, '$.conflictCopies') WHERE value <> OLD.id))
        WHERE user_id = OLD.user_id;
        UPDATE desktop_project_sync SET state_json = json_set(state_json,
          (SELECT '$.links."' || key || '".id' FROM json_each(state_json, '$.links') WHERE json_extract(value, '$.id') = OLD.id), 0)
        WHERE user_id = OLD.user_id AND EXISTS (
          SELECT 1 FROM json_each(state_json, '$.links') WHERE json_extract(value, '$.id') = OLD.id
        );
      END`) },
  ],
} as const satisfies LogicalMigration
