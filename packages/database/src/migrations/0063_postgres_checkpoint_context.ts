import type { LogicalMigration } from './plan.js'

export const postgresCheckpointContext = {
  id: '0063_postgres_checkpoint_context',
  targets: ['postgres'],
  prerequisites: ['agent_run_checkpoints'],
  tables: ['agent_run_checkpoint_context'],
  build: db => [
    db.schema.createTable('agent_run_checkpoint_context')
      .addColumn('user_id', 'uuid', column => column.notNull())
      .addColumn('session_id', 'integer', column => column.notNull())
      .addColumn('run_id', 'text', column => column.notNull())
      .addColumn('version', 'bigint', column => column.notNull())
      .addColumn('nonce', 'bytea', column => column.notNull())
      .addColumn('payload', 'bytea', column => column.notNull())
      .addPrimaryKeyConstraint('pk_agent_run_checkpoint_context', ['user_id', 'session_id', 'run_id'])
      .addForeignKeyConstraint('fk_agent_run_checkpoint_context_run',
        ['user_id', 'session_id', 'run_id'], 'agent_run_checkpoints',
        ['user_id', 'session_id', 'run_id'], constraint => constraint.onDelete('cascade')),
  ],
} as const satisfies LogicalMigration
