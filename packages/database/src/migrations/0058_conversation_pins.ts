import type { LogicalMigration } from './plan.js'

export const conversationPins = {
  id: '0058_conversation_pins',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['conversation_messages', 'conversation_sessions'],
  tables: ['conversation_pins', 'conversation_unpin_receipts'],
  indexes: ['ix_conversation_pins_session'],
  build: db => [
    db.schema.createTable('conversation_pins')
      .addColumn('id', 'text', column => column.primaryKey().notNull())
      .addColumn('message_id', 'integer', column => column.notNull().references('conversation_messages.id').onDelete('cascade'))
      .addColumn('session_id', 'integer', column => column.notNull().references('conversation_sessions.id').onDelete('cascade'))
      .addColumn('event_id', 'text', column => column.notNull())
      .addColumn('pinned_at', 'text', column => column.notNull())
      .addUniqueConstraint('uq_conversation_pins_target', ['message_id', 'event_id']),
    db.schema.createTable('conversation_unpin_receipts')
      .addColumn('session_id', 'integer', column => column.notNull().references('conversation_sessions.id').onDelete('cascade'))
      .addColumn('run_id', 'text', column => column.notNull())
      .addColumn('round_id', 'text', column => column.notNull())
      .addColumn('tool_call_id', 'text', column => column.notNull())
      .addColumn('pin_id', 'text', column => column.notNull())
      .addPrimaryKeyConstraint('pk_conversation_unpin_receipts', ['session_id', 'run_id', 'round_id', 'tool_call_id']),
    db.schema.createIndex('ix_conversation_pins_session').on('conversation_pins').columns(['session_id', 'pinned_at', 'id']),
  ],
} as const satisfies LogicalMigration
