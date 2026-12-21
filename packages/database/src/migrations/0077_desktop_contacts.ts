import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

const triggers = ['INSERT', 'UPDATE', 'DELETE'].map(operation => {
  const row = operation === 'DELETE' ? 'OLD' : 'NEW'
  const name = 'desktop_contact_' + operation.toLowerCase()
  return { name, statement: `CREATE TRIGGER ${name} AFTER ${operation} ON clients
    BEGIN
      INSERT INTO desktop_contact_clock(user_id,record_id,generation,operated_at)
      VALUES (${row}.user_id,${row}.id,lower(hex(randomblob(16))),strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      ON CONFLICT (user_id,record_id) DO UPDATE SET revision=revision+1,
        operated_at=excluded.operated_at${operation === 'INSERT' ? ', generation=excluded.generation' : ''};
    END` }
})

export const desktopContacts = {
  id: '0077_desktop_contacts',
  targets: ['sqlite'],
  prerequisites: ['clients', 'desktop_workspace_sync'],
  tables: ['desktop_contact_clock', 'desktop_contact_sync'],
  triggers: triggers.map(trigger => trigger.name),
  build: db => [
    db.schema.createTable('desktop_contact_sync')
      .addColumn('user_id', 'text', column => column.primaryKey().notNull())
      .addColumn('state_json', 'text', column => column.notNull()),
    db.schema.createTable('desktop_contact_clock')
      .addColumn('user_id', 'text', column => column.notNull())
      .addColumn('record_id', 'integer', column => column.notNull())
      .addColumn('generation', 'text', column => column.notNull())
      .addColumn('operated_at', 'text', column => column.notNull())
      .addColumn('revision', 'integer', column => column.notNull().defaultTo(1))
      .addPrimaryKeyConstraint('desktop_contact_key', ['user_id', 'record_id']),
    { compile: () => CompiledQuery.raw(`INSERT INTO desktop_contact_clock(user_id,record_id,generation,operated_at)
      SELECT user_id,id,lower(hex(randomblob(16))),strftime('%Y-%m-%dT%H:%M:%fZ',created_at) FROM clients`) },
    ...triggers.map(trigger => ({ compile: () => CompiledQuery.raw(trigger.statement) })),
  ],
} as const satisfies LogicalMigration
