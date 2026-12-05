import { CompiledQuery } from 'kysely'
import type { LogicalMigration } from './plan.js'

const tables = [
  ['mind_maps', 'id'],
  ['mind_canvas_items', 'canvas_id'],
  ['mind_relations', 'canvas_id'],
  ['mind_nodes', null],
] as const
const triggers = tables.flatMap(([table, field]) => (['INSERT', 'UPDATE', 'DELETE'] as const).map(operation => {
  const row = operation === 'DELETE' ? 'OLD' : 'NEW'
  const name = 'desktop_canvas_sync_' + table + '_' + operation.toLowerCase()
  const ids = field ? `SELECT ${row}.${field} AS id` : `SELECT canvas_id AS id FROM mind_canvas_items
    WHERE user_id=${row}.user_id AND node_id=${row}.id AND deleted_at IS NULL AND ${row}.kind='canvas_note'`
  return { name, text: `CREATE TRIGGER ${name} AFTER ${operation} ON ${table}
    BEGIN
      INSERT INTO desktop_canvas_clock(user_id,record_id,generation,operated_at,revision)
        SELECT ${row}.user_id,id,lower(hex(randomblob(16))),strftime('%Y-%m-%dT%H:%M:%fZ','now'),1
        FROM (${ids}) WHERE id IS NOT NULL
      ON CONFLICT(user_id,record_id) DO UPDATE SET operated_at=excluded.operated_at,revision=revision+1
        ${table === 'mind_maps' && operation === 'INSERT' ? ',generation=excluded.generation' : ''};
    END` }
}))

export const desktopCanvasSync = {
  id: '0069_desktop_canvas_sync',
  targets: ['sqlite'],
  prerequisites: ['desktop_workspace_clock', 'mind_maps', 'mind_canvas_items', 'mind_nodes', 'mind_relations'],
  tables: ['desktop_canvas_clock', 'workspace_canvas_keys'],
  triggers: triggers.map(trigger => trigger.name),
  build: db => [
    db.schema.createTable('desktop_canvas_clock')
      .addColumn('user_id', 'text', c => c.notNull()).addColumn('record_id', 'integer', c => c.notNull())
      .addColumn('generation', 'text', c => c.notNull()).addColumn('operated_at', 'text', c => c.notNull())
      .addColumn('revision', 'integer', c => c.notNull())
      .addPrimaryKeyConstraint('desktop_canvas_clock_key', ['user_id', 'record_id']),
    db.schema.createTable('workspace_canvas_keys')
      .addColumn('owner_id', 'text', c => c.notNull()).addColumn('canvas_id', 'integer', c => c.notNull())
      .addColumn('item_id', 'integer', c => c.notNull()).addColumn('item_key', 'text', c => c.notNull())
      .addPrimaryKeyConstraint('workspace_canvas_keys_pk', ['owner_id', 'canvas_id', 'item_id'])
      .addUniqueConstraint('workspace_canvas_keys_unique', ['owner_id', 'canvas_id', 'item_key']),
    { compile: () => CompiledQuery.raw(`INSERT INTO desktop_canvas_clock
      SELECT user_id,id,lower(hex(randomblob(16))),strftime('%Y-%m-%dT%H:%M:%fZ',updated_at),1 FROM mind_maps`) },
    ...triggers.map(trigger => ({ compile: () => CompiledQuery.raw(trigger.text) })),
  ],
} as const satisfies LogicalMigration
