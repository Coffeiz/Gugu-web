import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

export const contactLinks = {
  id: '0076_contact_links',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['clients', 'projects', 'calendar_events'],
  build: db => (['projects', 'calendar_events'] as const).flatMap(table => [
    db.schema.alterTable(table).addColumn('contact_id', 'integer', col => col.references('clients.id').onDelete('set null')),
    // 同名或已失效的历史名称仅保留原文，不猜测关联。
    { compile: () => CompiledQuery.raw(`UPDATE ${table} SET contact_id = (
      SELECT CASE WHEN count(*) = 1 THEN min(c.id) END FROM clients c
      WHERE c.user_id = ${table}.user_id AND c.name = ${table}.contact_name
    ) WHERE contact_name IS NOT NULL`) },
  ]),
} as const satisfies LogicalMigration
