import type { LogicalMigration } from './plan.js'

export const subagentWaitDeadline = {
  id: '0057_subagent_wait_deadline',
  targets: ['postgres'],
  prerequisites: ['agent_subagent_waits'],
  tables: ['agent_subagent_waits'],
  createdObjects: [],
  build: db => [db.schema.alterTable('agent_subagent_waits').addColumn('deadline_ms', 'bigint')],
} as const satisfies LogicalMigration
