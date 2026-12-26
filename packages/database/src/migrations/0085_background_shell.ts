import type { LogicalMigration } from './plan.js'

export const backgroundShell = {
  id: '0085_background_shell',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['agent_inbox_messages'],
  tables: ['agent_background_tasks'],
  indexes: ['ix_background_session', 'ix_background_recovery'],
  build: db => [
    db.schema.createTable('agent_background_tasks')
      .addColumn('id', 'text', c => c.primaryKey())
      .addColumn('user_id', 'text', c => c.notNull())
      .addColumn('session_id', 'text', c => c.notNull())
      .addColumn('run_id', 'text', c => c.notNull())
      .addColumn('tool_call_id', 'text', c => c.notNull())
      .addColumn('description', 'text', c => c.notNull())
      .addColumn('scope', 'text', c => c.notNull())
      .addColumn('status', 'text', c => c.notNull())
      .addColumn('termination_reason', 'text')
      .addColumn('pid', 'integer')
      .addColumn('exit_code', 'integer')
      .addColumn('signal', 'text')
      .addColumn('log_ref', 'text')
      .addColumn('log_bytes', 'integer', c => c.notNull().defaultTo(0))
      .addColumn('truncated', 'integer', c => c.notNull().defaultTo(0))
      .addColumn('max_runtime_seconds', 'integer', c => c.notNull())
      .addColumn('idle_timeout_seconds', 'integer', c => c.notNull())
      .addColumn('created_at', 'bigint', c => c.notNull())
      .addColumn('started_at', 'bigint')
      .addColumn('last_output_at', 'bigint')
      .addColumn('finished_at', 'bigint')
      .addColumn('heartbeat_at', 'bigint', c => c.notNull())
      .addColumn('inbox_delivered', 'integer', c => c.notNull().defaultTo(0))
      .addUniqueConstraint('uq_background_call', ['user_id', 'session_id', 'run_id', 'tool_call_id']),
    db.schema.createIndex('ix_background_session').on('agent_background_tasks').columns(['user_id', 'session_id', 'created_at']),
    db.schema.createIndex('ix_background_recovery').on('agent_background_tasks').columns(['status', 'heartbeat_at']),
  ],
} as const satisfies LogicalMigration
