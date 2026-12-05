import type { LogicalMigration } from './plan.js'

export const scheduledTaskModel = {
  id: '0072_scheduled_task_model',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['scheduled_tasks', 'conversation_sessions'],
  build: db => [
    db.schema.alterTable('scheduled_tasks').addColumn('model_id', 'text'),
    db.schema.alterTable('conversation_sessions').addColumn('model_id', 'text'),
  ],
} as const satisfies LogicalMigration
