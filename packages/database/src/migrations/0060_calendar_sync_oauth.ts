import type { LogicalMigration } from './plan.js'

export const calendarSyncOAuth = {
  id: '0060_calendar_sync_oauth',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['calendar_sync_connections'],
  tables: ['calendar_sync_oauth_states', 'calendar_sync_credentials'],
  build: db => [
    db.schema.createTable('calendar_sync_oauth_states')
      .addColumn('owner_id', 'text', c => c.primaryKey().notNull())
      .addColumn('state_hash', 'text', c => c.notNull())
      .addColumn('sealed_verifier', 'text', c => c.notNull())
      .addColumn('expires_at', 'text', c => c.notNull()),
    db.schema.createTable('calendar_sync_credentials')
      .addColumn('owner_id', 'text', c => c.notNull())
      .addColumn('connection_id', 'text', c => c.notNull())
      .addColumn('sealed_grant', 'text', c => c.notNull())
      .addPrimaryKeyConstraint('pk_calendar_sync_credentials', ['owner_id', 'connection_id'])
      .addForeignKeyConstraint('fk_calendar_sync_credentials_owner', ['owner_id', 'connection_id'], 'calendar_sync_connections', ['owner_id', 'id'], c => c.onDelete('cascade')),
  ],
} as const satisfies LogicalMigration
