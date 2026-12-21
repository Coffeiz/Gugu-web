import type { LogicalMigration } from './plan.js'

export const scheduledTaskLeases = {
  id: '0082_scheduled_task_leases',
  targets: ['postgres'],
  tables: ['scheduled_task_leases'],
  build: db => [
    db.schema.createTable('scheduled_task_leases')
      .addColumn('task_id', 'integer', column => column.primaryKey())
      .addColumn('owner_token', 'text', column => column.notNull())
      .addColumn('expires_at', 'timestamptz', column => column.notNull()),
  ],
} as const satisfies LogicalMigration
