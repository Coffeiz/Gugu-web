import type { PoolClient } from 'pg'

// Web Host 启动后才安装这些 public 触发器。创建和迁移复查共用 pg_get_triggerdef 的事件顺序与完整定义。
export const projectSyncTriggers = [
  'CREATE TRIGGER lock_project_sync BEFORE INSERT OR DELETE OR UPDATE ON public.projects FOR EACH STATEMENT EXECUTE FUNCTION gugu_sync.lock_project_writes()',
  'CREATE TRIGGER capture_project_sync AFTER INSERT OR DELETE OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION gugu_sync.capture_project()',
] as const

export const workspaceSyncTriggers = [
  ['calendar_events', 'calendar'], ['mind_nodes', 'note'], ['mind_maps', 'map'],
  ['mind_canvas_items', 'item'], ['mind_relations', 'relation'],
].flatMap(([table, kind]) => [
  `CREATE TRIGGER lock_sync_workspace BEFORE INSERT OR DELETE OR UPDATE ON public.${table} FOR EACH STATEMENT EXECUTE FUNCTION gugu_sync.lock_workspace_trigger()`,
  `CREATE TRIGGER capture_sync_workspace AFTER INSERT OR DELETE OR UPDATE ON public.${table} FOR EACH ROW EXECUTE FUNCTION gugu_sync.capture_native_workspace('${kind}')`,
])

export const notificationSyncTriggers = [
  "CREATE TRIGGER sync_notice_history AFTER INSERT OR DELETE ON public.site_notifications FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('target')",
  "CREATE TRIGGER sync_notice_read AFTER INSERT OR DELETE ON public.notification_reads FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('user_id')",
  "CREATE TRIGGER sync_notice_dismiss AFTER INSERT OR DELETE ON public.notification_dismissals FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('user_id')",
] as const

export async function readSyncInstallation(db: PoolClient) {
  const result = await db.query<{ schema: string; projects: boolean; workspace: boolean; notifications: boolean }>(`
    SELECT current_schema() AS schema,
      to_regclass('gugu_sync.project_sync_changes') IS NOT NULL AS projects,
      to_regclass('gugu_sync.dirty_canvases') IS NOT NULL AS workspace,
      to_regprocedure('gugu_sync.announce_notifications()') IS NOT NULL AS notifications`)
  return result.rows[0]!
}

export async function installedPublicSyncTriggers(db: PoolClient) {
  const state = await readSyncInstallation(db)
  if (state.schema !== 'public') return []
  return [
    ...(state.projects ? projectSyncTriggers : []),
    ...(state.workspace ? workspaceSyncTriggers : []),
    ...(state.notifications ? notificationSyncTriggers : []),
  ]
}
