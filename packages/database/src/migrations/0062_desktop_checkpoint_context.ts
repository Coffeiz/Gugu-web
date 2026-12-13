import type { LogicalMigration } from './plan.js'

export const desktopCheckpointContext = {
  id: '0062_desktop_checkpoint_context',
  targets: ['sqlite'],
  prerequisites: ['agent_run_checkpoints'],
  tables: ['desktop_agent_checkpoint_context'],
  build: db => [
    db.schema.createTable('desktop_agent_checkpoint_context')
      .addColumn('user_id', 'text', column => column.notNull())
      .addColumn('session_id', 'integer', column => column.notNull())
      .addColumn('run_id', 'text', column => column.notNull())
      .addColumn('version', 'integer', column => column.notNull())
      .addColumn('nonce', 'blob', column => column.notNull())
      .addColumn('payload', 'blob', column => column.notNull())
      .addPrimaryKeyConstraint('pk_desktop_agent_checkpoint_context', ['user_id', 'session_id', 'run_id'])
      .addForeignKeyConstraint('fk_desktop_agent_checkpoint_context_run',
        ['user_id', 'session_id', 'run_id'], 'agent_run_checkpoints',
        ['user_id', 'session_id', 'run_id'], constraint => constraint.onDelete('cascade')),
  ],
} as const satisfies LogicalMigration
