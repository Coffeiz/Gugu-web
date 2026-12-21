import { sessionFixtureSql } from './session-fixture.js'
import { subagentContinuationSchema } from '../../shared/subagent-continuations.js'
import { definePostgresMigration } from '../runner.js'

export const subagentContinuations = definePostgresMigration({
  revision: '0034_subagent_continuations',
  prerequisites: ['agent_subagent_bindings', 'agent_subagent_launches'],
  tables: ['agent_subagent_continuations', 'agent_subagent_execution_sessions', 'agent_subagent_execution_launches'],
  sql: sessionFixtureSql(subagentContinuationSchema('bytea').replaceAll('CREATE VIEW IF NOT EXISTS', 'CREATE VIEW')),
})
