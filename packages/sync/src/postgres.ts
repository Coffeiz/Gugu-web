import { installEnterpriseWorkspace, installEnterpriseNotificationEvents } from '#workspace-schema'
import type { Pool } from 'pg'
import { colors } from '#fields'
import { installMemoryCompaction } from '@gugu/sync/memory/compaction'
import { installMemoryRecords } from '@gugu/sync/memory/store'
import { installMemoryHistory } from '@gugu/sync/memory/history'

export const enterpriseProjectLock = 1937338019

/** WebHost单独装配。托管服务继续沿用自己的迁移账本。 */
export async function installEnterpriseProjectSync(pool: Pool) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    await db.query('SELECT pg_advisory_xact_lock($1)', [enterpriseProjectLock])
    if (!(await db.query("SELECT to_regclass('gugu_sync.project_sync_changes') AS existing")).rows[0].existing) {
      await db.query(`
        LOCK TABLE public.projects IN SHARE ROW EXCLUSIVE MODE;
        CREATE SCHEMA IF NOT EXISTS gugu_sync;
        CREATE TABLE gugu_sync.project_sync_changes (
          cursor bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
          sync_id uuid NOT NULL, mutation_id uuid NOT NULL, project_id integer NOT NULL,
          version integer NOT NULL, fingerprint text NOT NULL, operation text NOT NULL
            CHECK (operation IN ('upsert', 'delete')), data jsonb, operated_at timestamptz,
          UNIQUE(owner_id, mutation_id), UNIQUE(owner_id, sync_id, version)
        );
        CREATE INDEX project_sync_owner_cursor ON gugu_sync.project_sync_changes(owner_id,cursor);
        CREATE INDEX project_sync_owner_project ON gugu_sync.project_sync_changes(owner_id,project_id,version DESC);

        CREATE FUNCTION gugu_sync.project_snapshot(p public.projects) RETURNS jsonb
        LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
          SELECT jsonb_build_object(
            'name',p.name,'summary',p.summary,'status',p.status,'start_date',p.start_date,
            'deadline',p.deadline,'priority',p.priority,'archived',p.archived,'client',p.contact_name,
            'color', CASE p.color ${Object.entries(colors).map(([key,value]) => `WHEN '${value}' THEN '${key}'`).join(' ')} ELSE NULL END,
            'progress',p.progress,'stages',p.stages_json::jsonb,'current_stage',p.current_stage)
            || CASE WHEN p.status='done' AND p.done_at IS NOT NULL THEN jsonb_build_object('done_at',to_char(p.done_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) ELSE '{}'::jsonb END
        $$;

        INSERT INTO gugu_sync.project_sync_changes(owner_id,sync_id,mutation_id,project_id,version,fingerprint,operation,data,operated_at)
        SELECT user_id,gen_random_uuid(),gen_random_uuid(),id,version,'host',
          CASE WHEN deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,gugu_sync.project_snapshot(p),coalesce(deleted_at,updated_at,created_at)
        FROM public.projects p WHERE user_id IS NOT NULL;

        CREATE FUNCTION gugu_sync.lock_project_writes() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN PERFORM pg_advisory_xact_lock(${enterpriseProjectLock}::bigint); RETURN NULL; END $$;

        CREATE FUNCTION gugu_sync.capture_project() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        DECLARE p public.projects; previous gugu_sync.project_sync_changes; verb text;
        BEGIN
          IF current_setting('gugu_sync.applying',true)='1' THEN RETURN NULL; END IF;
          IF TG_OP='DELETE' THEN p:=OLD; ELSE p:=NEW; END IF;
          IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p.user_id) THEN RETURN NULL; END IF;
          SELECT * INTO previous FROM gugu_sync.project_sync_changes
            WHERE owner_id=p.user_id AND project_id=p.id ORDER BY version DESC LIMIT 1;
          IF TG_OP='DELETE' AND previous.operation='delete' THEN RETURN NULL; END IF;
          IF TG_OP='DELETE' OR p.deleted_at IS NOT NULL THEN verb:='delete'; ELSE verb:='upsert'; END IF;
          IF TG_OP='DELETE' THEN p.version:=p.version+1; END IF;
          IF previous.version IS NOT NULL AND p.version<=previous.version THEN
            IF previous.operation=verb AND previous.data=gugu_sync.project_snapshot(p) THEN RETURN NULL; END IF;
            RAISE EXCEPTION 'project sync version must advance';
          END IF;
          INSERT INTO gugu_sync.project_sync_changes(owner_id,sync_id,mutation_id,project_id,version,fingerprint,operation,data,operated_at)
            VALUES(p.user_id,coalesce(previous.sync_id,gen_random_uuid()),gen_random_uuid(),p.id,p.version,'host',verb,
              gugu_sync.project_snapshot(p),clock_timestamp());
          RETURN NULL;
        END $$;

        CREATE FUNCTION gugu_sync.announce_project() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
        BEGIN
          PERFORM pg_notify('gugu_webhost_sync',NEW.owner_id::text || ':projects');
          RETURN NULL;
        END $$;
        CREATE TRIGGER lock_project_sync BEFORE INSERT OR UPDATE OR DELETE ON public.projects
          FOR EACH STATEMENT EXECUTE FUNCTION gugu_sync.lock_project_writes();
        CREATE TRIGGER capture_project_sync AFTER INSERT OR UPDATE OR DELETE ON public.projects
          FOR EACH ROW EXECUTE FUNCTION gugu_sync.capture_project();
        CREATE TRIGGER announce_project_sync AFTER INSERT ON gugu_sync.project_sync_changes
          FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_project();
      `)
    }
    await db.query(`CREATE TABLE IF NOT EXISTS gugu_sync.revoked_sessions (
      digest text PRIMARY KEY, expires_at timestamptz NOT NULL
    )`)
    if (!(await db.query("SELECT to_regclass('gugu_sync.dirty_canvases') AS existing")).rows[0].existing) {
      await db.query('LOCK TABLE public.calendar_events,public.mind_nodes,public.mind_maps,public.mind_canvas_items,public.mind_relations IN SHARE ROW EXCLUSIVE MODE')
      await installEnterpriseWorkspace(db, enterpriseProjectLock)
    }
    if (!(await db.query("SELECT to_regprocedure('gugu_sync.announce_notifications()') AS existing")).rows[0].existing)
      await installEnterpriseNotificationEvents(db)
    if (!(await db.query("SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('gugu_sync.memory_compaction_jobs') AND attname='payload' AND NOT attisdropped")).rowCount)
      await installMemoryCompaction(db)
    if (!(await db.query("SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('gugu_sync.memory_host_replica') AND attname='history' AND NOT attisdropped")).rowCount)
      await installMemoryRecords(db)
    if (!(await db.query("SELECT to_regclass('gugu_sync.memory_history_turns') AS existing")).rows[0].existing)
      await installMemoryHistory(db)
    await db.query('COMMIT')
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}
