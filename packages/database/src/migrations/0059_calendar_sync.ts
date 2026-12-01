import type { LogicalMigration } from './plan.js'

export const calendarSync = {
  id: '0059_calendar_sync',
  targets: ['postgres', 'sqlite'],
  prerequisites: ['calendar_events'],
  tables: ['calendar_sync_connections', 'calendar_sync_calendars', 'calendar_sync_events'],
  build: db => [
    db.schema.createTable('calendar_sync_connections')
      .addColumn('owner_id', 'text', c => c.notNull())
      .addColumn('id', 'text', c => c.notNull())
      .addColumn('provider', 'text', c => c.notNull())
      .addColumn('label', 'text', c => c.notNull())
      .addPrimaryKeyConstraint('pk_calendar_sync_connections', ['owner_id', 'id']),
    db.schema.createTable('calendar_sync_calendars')
      .addColumn('owner_id', 'text', c => c.notNull())
      .addColumn('connection_id', 'text', c => c.notNull())
      .addColumn('calendar_id', 'text', c => c.notNull())
      .addColumn('label', 'text', c => c.notNull())
      .addColumn('revision', 'integer', c => c.notNull().defaultTo(0))
      .addColumn('cursor', 'text')
      .addColumn('synced_at', 'text')
      .addPrimaryKeyConstraint('pk_calendar_sync_calendars', ['owner_id', 'connection_id', 'calendar_id'])
      .addForeignKeyConstraint('fk_calendar_sync_connection', ['owner_id', 'connection_id'], 'calendar_sync_connections', ['owner_id', 'id'], c => c.onDelete('cascade')),
    db.schema.createTable('calendar_sync_events')
      .addColumn('owner_id', 'text', c => c.notNull())
      .addColumn('connection_id', 'text', c => c.notNull())
      .addColumn('calendar_id', 'text', c => c.notNull())
      .addColumn('event_id', 'text', c => c.notNull())
      .addColumn('event_json', 'text', c => c.notNull())
      .addPrimaryKeyConstraint('pk_calendar_sync_events', ['owner_id', 'connection_id', 'calendar_id', 'event_id'])
      .addForeignKeyConstraint('fk_calendar_sync_calendar', ['owner_id', 'connection_id', 'calendar_id'], 'calendar_sync_calendars', ['owner_id', 'connection_id', 'calendar_id'], c => c.onDelete('cascade')),
  ],
} as const satisfies LogicalMigration
