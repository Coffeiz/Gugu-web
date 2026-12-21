import type { LogicalMigration } from './plan.js'

export const desktopProjectSync = {
  id: '0064_desktop_project_sync',
  targets: ['sqlite'],
  prerequisites: ['projects'],
  tables: ['desktop_project_sync'],
  build: db => [
    db.schema.createTable('desktop_project_sync')
      .addColumn('user_id', 'text', column => column.primaryKey().notNull())
      .addColumn('state_json', 'text', column => column.notNull()),
  ],
} as const satisfies LogicalMigration
