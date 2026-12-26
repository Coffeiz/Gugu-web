import type { LogicalMigration } from './plan.js'

export const relayUsage = {
  id: '0084_relay_usage',
  targets: ['postgres'],
  prerequisites: ['agent_usage'],
  indexes: ['gugu_usage_relay_call'],
  build: db => [
    db.schema.alterTable('agent_usage').addColumn('relay_call_id', 'uuid').addColumn('relay_report', 'jsonb'),
    db.schema.createIndex('gugu_usage_relay_call').on('agent_usage').unique()
      .columns(['user_id', 'relay_call_id']).where('relay_call_id', 'is not', null),
  ],
} as const satisfies LogicalMigration
