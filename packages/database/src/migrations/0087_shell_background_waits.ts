import type { LogicalMigration } from './plan.js'

// 只有显式等待的任务可以跨 Run 唤醒。随任务删除，普通后台任务继续仅向原 Run 投递。
export const shellBackgroundWaits = {
  id: '0087_shell_background_waits',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['agent_background_tasks'],
  tables: ['agent_shell_background_waits'],
  build: db => [
    db.schema.createTable('agent_shell_background_waits')
      .addColumn('task_id', 'text', c => c.primaryKey().references('agent_background_tasks.id').onDelete('cascade')),
  ],
} as const satisfies LogicalMigration
