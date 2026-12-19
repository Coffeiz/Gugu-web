import type { LogicalMigration } from './plan.js'

/** 跨会话发送回执：同一工具调用重复交付时返回原消息与目标运行，不重复写入。 */
export const conversationSessionSendReceipts = {
  id: '0078_conversation_session_send_receipts',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['conversation_messages', 'conversation_sessions'],
  tables: ['conversation_session_send_receipts'],
  build: db => [db.schema.createTable('conversation_session_send_receipts')
    .addColumn('session_id', 'integer', column => column.notNull().references('conversation_sessions.id').onDelete('cascade'))
    .addColumn('run_id', 'text', column => column.notNull())
    .addColumn('round_id', 'text', column => column.notNull())
    .addColumn('tool_call_id', 'text', column => column.notNull())
    .addColumn('target_session_id', 'integer', column => column.notNull())
    .addColumn('message_id', 'integer', column => column.notNull())
    .addColumn('target_run_id', 'text', column => column.notNull())
    .addColumn('dispatch', 'text', column => column.notNull())
    .addPrimaryKeyConstraint('pk_conversation_session_send_receipts', ['session_id', 'run_id', 'round_id', 'tool_call_id'])],
} as const satisfies LogicalMigration
