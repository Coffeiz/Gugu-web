import type { LogicalMigration } from './plan.js'

// 保留首版任务及回执，存量活动行由原宿主结束或心跳对账释放。
export const backgroundSlots = {
  id: '0086_background_slots',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['agent_background_tasks'],
  refreshSqliteDefinitions: ['0085_background_shell'],
  indexes: ['uq_background_slot'],
  build: db => [
    db.schema.alterTable('agent_background_tasks').addColumn('slot', 'integer'),
    db.schema.createIndex('uq_background_slot').on('agent_background_tasks').unique().columns(['user_id', 'slot']),
  ],
} as const satisfies LogicalMigration
