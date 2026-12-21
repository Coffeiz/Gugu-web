import type { LogicalMigration } from './plan.js'

/** 保留既有消息的空来源，供咕咕消息以独立来源标记参与筛选和审计。 */
export const conversationMessageOrigin = {
  id: '0079_conversation_message_origin',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['conversation_messages'],
  build: db => [db.schema.alterTable('conversation_messages').addColumn('origin', 'text')],
} as const satisfies LogicalMigration
