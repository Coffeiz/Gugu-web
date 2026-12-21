import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const sessionTables: Readonly<Record<string, string>> = {
  conversation_sessions: 'agent_sessions',
  conversation_messages: 'agent_messages',
  conversation_batches: 'agent_message_batches',
  conversation_pending_queues: 'agent_pending_queues',
  conversation_pins: 'agent_session_pins',
  conversation_unpin_receipts: 'agent_unpin_receipts',
  conversation_session_send_receipts: 'agent_session_send_receipts',
  agent_subagent_conversations: 'agent_subagent_bindings',
}

export const sessionRevision = '0080_agent_sessions'
export const sessionRenames = Object.entries(sessionTables).map(([from, to]) =>
  ({ from, ddl: `ALTER TABLE "${from}" RENAME TO "${to}"` }))
export const sequenceColumnRename = 'ALTER TABLE "agent_messages" RENAME COLUMN "conversation_seq" TO "message_seq"'

// 原位改名保留行、外键、触发器和索引。历史迁移仍按原始 SQL 校验。
const statement = (ddl: string) => ({ compile: () => CompiledQuery.raw(ddl) })
export const agentSessions = {
  id: sessionRevision,
  targets: ['sqlite', 'postgres'],
  tables: Object.values(sessionTables),
  refreshSqliteDefinitions: [
    '0049_conversation_role_sequence', '0050_agent_chat_receipts',
    '0056_desktop_im_reflection_job_columns', '0058_conversation_pins',
    '0073_desktop_subagent_executions', '0074_desktop_chat_attachment_directory',
    '0078_conversation_session_send_receipts',
  ],
  build: () => [...sessionRenames.map(({ ddl }) => statement(ddl)), statement(sequenceColumnRename)],
  after: {
    postgres: () => ['conversation_batches', 'conversation_messages', 'conversation_sessions'].map(from =>
      statement(`ALTER SEQUENCE "${from}_id_seq" RENAME TO "${sessionTables[from]}_id_seq"`)),
  },
} as const satisfies LogicalMigration
