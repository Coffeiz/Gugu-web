import { compileLogicalMigrations } from '../../../../packages/database/src/migrations/plan.js'
import { postgresCheckpointContext } from '../../../../packages/database/src/migrations/0063_postgres_checkpoint_context.js'

export const checkpointContextSql = compileLogicalMigrations('postgres', [postgresCheckpointContext])[0]!
  .statements.map(statement => statement.sql).join(';\n')
