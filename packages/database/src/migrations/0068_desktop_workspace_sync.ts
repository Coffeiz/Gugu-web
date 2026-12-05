import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

const scopes = [
  { kind: 'calendar', table: 'calendar_events', condition: '' },
  { kind: 'note', table: 'mind_nodes', condition: " WHEN $row.kind = 'note'" },
] as const
const operations = ['INSERT', 'UPDATE', 'DELETE'] as const
const triggers = scopes.flatMap(scope => operations.map(operation => {
  const row = operation === 'DELETE' ? 'OLD' : 'NEW'
  const name = 'desktop_workspace_' + scope.kind + '_' + operation.toLowerCase()
  return { name, statement: `CREATE TRIGGER ${name} AFTER ${operation} ON ${scope.table}${scope.condition.replace('$row', row)}
    BEGIN
      INSERT INTO desktop_workspace_clock(user_id,kind,record_id,generation,operated_at)
      VALUES (${row}.user_id,'${scope.kind}',${row}.id, lower(hex(randomblob(16))), strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ON CONFLICT (user_id,kind,record_id) DO UPDATE SET
        operated_at=excluded.operated_at${operation === 'INSERT' ? ', generation=excluded.generation' : ''};
    END` }
}))

export const desktopWorkspaceSync = {
  id: '0068_desktop_workspace_sync',
  targets: ['sqlite'],
  prerequisites: ['desktop_project_sync', 'calendar_events', 'mind_nodes'],
  tables: ['desktop_workspace_sync', 'desktop_workspace_clock'],
  triggers: triggers.map(trigger => trigger.name),
  build: db => [
    db.schema.createTable('desktop_workspace_sync')
      .addColumn('user_id', 'text', column => column.primaryKey().notNull())
      .addColumn('state_json', 'text', column => column.notNull()),
    db.schema.createTable('desktop_workspace_clock')
      .addColumn('user_id', 'text', column => column.notNull())
      .addColumn('kind', 'text', column => column.notNull())
      .addColumn('record_id', 'integer', column => column.notNull())
      .addColumn('generation', 'text', column => column.notNull())
      .addColumn('operated_at', 'text', column => column.notNull())
      .addPrimaryKeyConstraint('desktop_workspace_clock_key', ['user_id', 'kind', 'record_id']),
    { compile: () => CompiledQuery.raw(`INSERT INTO desktop_workspace_clock(user_id,kind,record_id,generation,operated_at)
      SELECT user_id,'calendar',id,lower(hex(randomblob(16))),
        strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(deleted_at,created_at)) FROM calendar_events
      UNION ALL SELECT user_id,'note',id,lower(hex(randomblob(16))),
        strftime('%Y-%m-%dT%H:%M:%fZ',coalesce(deleted_at,updated_at)) FROM mind_nodes WHERE kind='note'`) },
    ...triggers.map(trigger => ({ compile: () => CompiledQuery.raw(trigger.statement) })),
  ],
} as const satisfies LogicalMigration
