import type { LogicalMigration } from './plan.js'

export const userModelPresets = {
  id: '0083_user_model_presets',
  targets: ['postgres'],
  tables: ['user_model_presets'],
  build: db => [
    db.schema.createTable('user_model_presets')
      .addColumn('user_id', 'uuid', c => c.notNull().references('users.id').onDelete('cascade'))
      .addColumn('capability', 'text', c => c.notNull())
      .addColumn('preset_id', 'text', c => c.notNull())
      .addPrimaryKeyConstraint('user_model_presets_pkey', ['user_id', 'capability']),
  ],
} as const satisfies LogicalMigration
