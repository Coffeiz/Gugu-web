import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const desktopProjectSyncDirty = {
  id: '0066_desktop_project_sync_dirty',
  targets: ['sqlite'],
  prerequisites: ['projects', 'desktop_project_sync'],
  triggers: ['desktop_project_sync_mark_dirty'],
  build: () => [
    { compile: () => CompiledQuery.raw(`CREATE TRIGGER desktop_project_sync_mark_dirty AFTER UPDATE ON projects
      BEGIN
        UPDATE desktop_project_sync SET state_json = json_set(state_json,
          (SELECT '$.links."' || key || '".dirty' FROM json_each(state_json, '$.links') WHERE json_extract(value, '$.id') = NEW.id),
          json('true'))
        WHERE user_id = NEW.user_id AND EXISTS (
          SELECT 1 FROM json_each(state_json, '$.links')
          WHERE json_extract(value, '$.id') = NEW.id AND json_extract(value, '$.dirty') IS NOT TRUE
        );
      END`) },
  ],
} as const satisfies LogicalMigration
