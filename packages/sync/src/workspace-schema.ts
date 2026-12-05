import type { PoolClient } from 'pg'

export async function installEnterpriseWorkspace(db: PoolClient, lock: number) {
  await db.query(String.raw`
CREATE SEQUENCE gugu_sync.workspace_sync_cursor;
CREATE TABLE gugu_sync.workspace_sync_objects (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('calendar', 'note')),
  sync_id uuid NOT NULL,
  record_id integer NOT NULL,
  version integer NOT NULL,
  operated_at timestamptz NOT NULL,
  cursor bigint NOT NULL DEFAULT nextval('gugu_sync.workspace_sync_cursor'),
  data jsonb,
  PRIMARY KEY (owner_id, kind, sync_id),
  UNIQUE (owner_id, kind, record_id)
);
CREATE INDEX workspace_sync_owner_cursor ON gugu_sync.workspace_sync_objects(owner_id, cursor);
CREATE TABLE gugu_sync.workspace_sync_receipts (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mutation_id uuid NOT NULL,
  fingerprint text NOT NULL,
  result jsonb NOT NULL,
  PRIMARY KEY (owner_id, mutation_id)
);

CREATE FUNCTION gugu_sync.workspace_sync_snapshot(kind text, record jsonb) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN record->>'deleted_at' IS NOT NULL THEN NULL
    WHEN kind = 'calendar' THEN jsonb_build_object(
      'title', record->'title', 'date', record->'date', 'time', record->'time', 'end_time', record->'end_time',
      'type', record->'type', 'contact_name', record->'contact_name', 'description', record->'description')
      || CASE
        WHEN record->>'project_id' IS NULL THEN jsonb_build_object('project_sync_id', NULL)
        ELSE coalesce((
          SELECT CASE WHEN operation = 'upsert' THEN jsonb_build_object('project_sync_id', sync_id) END
          FROM gugu_sync.project_sync_changes
          WHERE owner_id = (record->>'user_id')::uuid AND project_id = (record->>'project_id')::integer
          ORDER BY version DESC LIMIT 1
        ), '{}'::jsonb)
      END
    ELSE jsonb_build_object('title', record->'title', 'color', record->'color',
      'content_md', regexp_replace(record->>'content_md', '\[\[[a-z_]+:[^|\]]+\|([^\]]*)\]\]', '\1', 'g'),
      'captured_at', to_char((record->>'captured_at')::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
  END
$$;

CREATE FUNCTION gugu_sync.capture_workspace_sync(resource text, owner uuid, item integer, incoming uuid, stamp timestamptz)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  source jsonb;
  body jsonb;
BEGIN
  IF resource = 'calendar' THEN
    SELECT to_jsonb(e) INTO source FROM public.calendar_events e WHERE user_id = owner AND id = item;
  ELSIF resource = 'note' THEN
    SELECT to_jsonb(n) INTO source FROM public.mind_nodes n WHERE user_id = owner AND id = item AND kind = 'note';
  END IF;
  IF source IS NULL THEN RETURN; END IF;
  body := gugu_sync.workspace_sync_snapshot(resource, source);
  PERFORM pg_advisory_xact_lock(hashtextextended('saas-workspace-sync:' || owner::text, 0));
  INSERT INTO gugu_sync.workspace_sync_objects(owner_id, kind, sync_id, record_id, version, operated_at, data)
    VALUES (owner, resource, coalesce(incoming, gen_random_uuid()), item, 1, coalesce(stamp, clock_timestamp()), body)
  ON CONFLICT (owner_id, kind, record_id) DO UPDATE SET
    version = workspace_sync_objects.version + 1,
    operated_at = greatest(excluded.operated_at, workspace_sync_objects.operated_at),
    data = excluded.data, cursor = excluded.cursor
  WHERE workspace_sync_objects.data IS DISTINCT FROM excluded.data OR incoming IS NOT NULL;
END
$$;

INSERT INTO gugu_sync.workspace_sync_objects(owner_id, kind, sync_id, record_id, version, operated_at, data)
SELECT user_id, 'calendar', gen_random_uuid(), id, 1, coalesce(deleted_at, created_at),
  gugu_sync.workspace_sync_snapshot('calendar', to_jsonb(e)) FROM public.calendar_events e WHERE deleted_at IS NULL
UNION ALL
SELECT user_id, 'note', gen_random_uuid(), id, 1, updated_at,
  gugu_sync.workspace_sync_snapshot('note', to_jsonb(n)) FROM public.mind_nodes n WHERE kind = 'note' AND deleted_at IS NULL;

CREATE TABLE gugu_sync.workspace_sync_canvases (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'canvas' CHECK (kind = 'canvas'),
  sync_id uuid NOT NULL,
  record_id integer NOT NULL,
  version integer NOT NULL,
  operated_at timestamptz NOT NULL,
  cursor bigint NOT NULL DEFAULT nextval('gugu_sync.workspace_sync_cursor'),
  data jsonb,
  PRIMARY KEY (owner_id, sync_id),
  UNIQUE (owner_id, record_id)
);
CREATE INDEX workspace_canvas_sync_owner_cursor ON gugu_sync.workspace_sync_canvases(owner_id, cursor);

CREATE TABLE gugu_sync.workspace_canvas_keys (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  canvas_id integer NOT NULL,
  item_id integer NOT NULL,
  item_key text NOT NULL,
  PRIMARY KEY (owner_id, canvas_id, item_id),
  UNIQUE (owner_id, canvas_id, item_key)
);

CREATE TABLE gugu_sync.dirty_canvases (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  record_id integer NOT NULL, operated_at timestamptz NOT NULL, PRIMARY KEY(owner_id, record_id)
);
INSERT INTO gugu_sync.dirty_canvases SELECT user_id,id,updated_at FROM public.mind_maps WHERE deleted_at IS NULL;
CREATE TABLE gugu_sync.task_notification_receipts (
  owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_id uuid NOT NULL, mutation_id uuid NOT NULL, PRIMARY KEY(owner_id,device_id,mutation_id)
);

CREATE FUNCTION gugu_sync.lock_workspace_writes() RETURNS void LANGUAGE sql SET search_path = pg_catalog AS $$
  SELECT pg_advisory_xact_lock(${lock}::bigint)
$$;
CREATE FUNCTION gugu_sync.lock_workspace_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN PERFORM gugu_sync.lock_workspace_writes(); RETURN NULL; END $$;
CREATE FUNCTION gugu_sync.announce_workspace() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN PERFORM pg_notify('gugu_webhost_sync',NEW.owner_id::text || ':workspace'); RETURN NULL; END $$;
CREATE TRIGGER workspace_changed AFTER INSERT OR UPDATE ON gugu_sync.workspace_sync_objects
  FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_workspace();
CREATE TRIGGER canvas_changed AFTER INSERT OR UPDATE ON gugu_sync.workspace_sync_canvases
  FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_workspace();
CREATE TRIGGER dirty_canvas_changed AFTER INSERT OR UPDATE ON gugu_sync.dirty_canvases
  FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_workspace();

CREATE FUNCTION gugu_sync.capture_native_workspace() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE item jsonb; owner uuid; item_id integer; canvas integer;
BEGIN
  IF TG_OP='DELETE' THEN item:=to_jsonb(OLD); ELSE item:=to_jsonb(NEW); END IF;
  owner:=(item->>'user_id')::uuid;
  item_id:=(item->>'id')::integer;
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=owner) THEN RETURN NULL; END IF;
  IF TG_ARGV[0] IN ('calendar','note') AND (TG_ARGV[0]='calendar' OR item->>'kind'='note')
     AND current_setting('gugu_sync.applying_workspace',true) IS DISTINCT FROM '1' THEN
    IF TG_OP='DELETE' THEN
      UPDATE gugu_sync.workspace_sync_objects SET data=NULL,version=version+1,
        cursor=nextval('gugu_sync.workspace_sync_cursor'),operated_at=clock_timestamp()
        WHERE owner_id=owner AND kind=TG_ARGV[0] AND record_id=item_id AND data IS NOT NULL;
    ELSE
      PERFORM gugu_sync.capture_workspace_sync(TG_ARGV[0],owner,item_id,NULL,NULL);
    END IF;
  END IF;
  IF TG_ARGV[0]='note' THEN
    INSERT INTO gugu_sync.dirty_canvases(owner_id,record_id,operated_at)
      SELECT DISTINCT owner,canvas_id,statement_timestamp() FROM public.mind_canvas_items WHERE user_id=owner AND node_id=item_id
      ON CONFLICT (owner_id,record_id) DO UPDATE SET operated_at=greatest(dirty_canvases.operated_at,excluded.operated_at);
  ELSIF TG_ARGV[0]<>'calendar' THEN
    canvas:=CASE WHEN TG_ARGV[0]='map' THEN item_id ELSE (item->>'canvas_id')::integer END;
    IF canvas IS NOT NULL THEN
      INSERT INTO gugu_sync.dirty_canvases VALUES(owner,canvas,statement_timestamp())
        ON CONFLICT (owner_id,record_id) DO UPDATE SET operated_at=greatest(dirty_canvases.operated_at,excluded.operated_at);
    END IF;
  END IF;
  RETURN NULL;
END $$;
`)
  for (const [table, kind] of [
    ['calendar_events', 'calendar'], ['mind_nodes', 'note'],
    ['mind_maps', 'map'], ['mind_canvas_items', 'item'], ['mind_relations', 'relation'],
  ] as const) {
    await db.query(`CREATE TRIGGER lock_sync_workspace BEFORE INSERT OR UPDATE OR DELETE ON public.${table}
      FOR EACH STATEMENT EXECUTE FUNCTION gugu_sync.lock_workspace_trigger();
      CREATE TRIGGER capture_sync_workspace AFTER INSERT OR UPDATE OR DELETE ON public.${table}
      FOR EACH ROW EXECUTE FUNCTION gugu_sync.capture_native_workspace('${kind}');`)
  }
}

export async function installEnterpriseNotificationEvents(db: PoolClient) {
  await db.query(`
    CREATE FUNCTION gugu_sync.announce_notifications() RETURNS trigger LANGUAGE plpgsql
    SET search_path = pg_catalog AS $$
    DECLARE item jsonb; target text;
    BEGIN
      IF TG_OP='DELETE' THEN item:=to_jsonb(OLD); ELSE item:=to_jsonb(NEW); END IF;
      target:=item->>TG_ARGV[0];
      IF target='all' OR target ~ '^[0-9a-f-]{36}$' THEN
        PERFORM pg_notify('gugu_webhost_sync',target || ':notifications');
      END IF;
      RETURN NULL;
    END $$;
    CREATE TRIGGER sync_notice_history AFTER INSERT OR DELETE ON public.site_notifications
      FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('target');
    CREATE TRIGGER sync_notice_read AFTER INSERT OR DELETE ON public.notification_reads
      FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('user_id');
    CREATE TRIGGER sync_notice_dismiss AFTER INSERT OR DELETE ON public.notification_dismissals
      FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_notifications('user_id');
  `)
}
