import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

/** 保留工作区、关联和文件。恢复可选性时不自动恢复无人值守执行。 */
export const workspaceLifecycle = {
  id: '0081_workspace_lifecycle',
  targets: ['postgres'],
  prerequisites: ['workspaces', 'scheduled_tasks'],
  tables: ['workspaces'],
  createdObjects: [],
  build: () => [
    { compile: () => CompiledQuery.raw(`UPDATE scheduled_tasks AS t SET enabled = FALSE
      FROM workspaces AS w WHERE t.workspace_id = w.id AND t.user_id = w.user_id
      AND t.enabled AND NOT w.enabled`) },
    { compile: () => CompiledQuery.raw('ALTER TABLE workspaces DROP COLUMN enabled') },
  ],
} as const satisfies LogicalMigration
