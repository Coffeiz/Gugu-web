import type { LogicalMigration } from './plan.js'

export const subagentBackgroundWaits = {
  id: '0061_subagent_background_waits',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['agent_subagent_deliveries'],
  tables: ['agent_subagent_background_waits'],
  indexes: ['ix_subagent_background_wait_deadline'],
  build: db => [
    db.schema.createTable('agent_subagent_background_waits')
      .addColumn('owner_id', 'text', column => column.notNull())
      .addColumn('parent_session_id', 'text', column => column.notNull())
      .addColumn('waiting_run_id', 'text', column => column.notNull())
      .addColumn('tool_call_id', 'text', column => column.notNull())
      .addColumn('child_parent_run_id', 'text', column => column.notNull())
      .addColumn('child_id', 'text', column => column.notNull())
      .addColumn('deadline_ms', 'bigint')
      .addColumn('resolution', 'text')
      .addPrimaryKeyConstraint('pk_subagent_background_wait', ['owner_id', 'parent_session_id', 'waiting_run_id', 'tool_call_id'])
      .addForeignKeyConstraint('fk_subagent_background_wait_child',
        ['owner_id', 'parent_session_id', 'child_parent_run_id', 'child_id'], 'agent_subagent_deliveries',
        ['owner_id', 'parent_session_id', 'parent_run_id', 'child_id'], constraint => constraint.onDelete('cascade')),
    db.schema.createIndex('ix_subagent_background_wait_deadline').on('agent_subagent_background_waits')
      .columns(['resolution', 'deadline_ms']),
  ],
} as const satisfies LogicalMigration
