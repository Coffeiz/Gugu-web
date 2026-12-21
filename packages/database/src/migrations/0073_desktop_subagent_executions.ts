import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'
import { subagentConversationSchema } from '../shared/subagent-conversations.js'
import { subagentExecutionMigration } from '../shared/subagent-executions.js'

export const desktopSubagentExecutions = {
  id: '0073_desktop_subagent_executions',
  targets: ['sqlite'],
  prerequisites: ['agent_subagent_deliveries', 'agent_subagent_sessions', 'agent_subagent_launches', 'agent_subagent_continuations'],
  tables: ['agent_subagent_conversations', 'agent_subagent_executions'],
  build: () => (subagentConversationSchema('lower(hex(randomblob(4)))') + subagentExecutionMigration('BLOB'))
    .split(';').map(sql => sql.trim()).filter(Boolean).map(sql => ({ compile: () => CompiledQuery.raw(sql) })),
} as const satisfies LogicalMigration
