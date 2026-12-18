import type { PoolClient } from 'pg'
import { contactSyncTriggers } from '@gugu/database/postgres/sync-triggers'

/** 在安装事务持锁期间补录存量联系人，原生写入和同步写入共用同一捕获路径。 */
export async function installContacts(db: PoolClient) {
  await db.query(contactSchema)
}

const contactSchema = `
    LOCK TABLE public.clients IN SHARE ROW EXCLUSIVE MODE;
    CREATE TABLE gugu_sync.contact_sync_objects (
      owner_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      kind text NOT NULL DEFAULT 'contact' CHECK (kind = 'contact'),
      sync_id uuid NOT NULL DEFAULT gen_random_uuid(),
      record_id integer NOT NULL,
      version integer NOT NULL DEFAULT 1,
      operated_at timestamptz NOT NULL,
      cursor bigint GENERATED ALWAYS AS IDENTITY,
      data jsonb,
      PRIMARY KEY (owner_id,sync_id), UNIQUE(owner_id,record_id)
    );
    CREATE INDEX contact_sync_owner_cursor ON gugu_sync.contact_sync_objects(owner_id,cursor);
    CREATE FUNCTION gugu_sync.contact_snapshot(c public.clients) RETURNS jsonb
    LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
      SELECT jsonb_build_object('name',c.name,'phone',c.phone,'email',c.email,'address',c.address,'notes',c.notes)
    $$;
    INSERT INTO gugu_sync.contact_sync_objects(owner_id,record_id,operated_at,data)
      SELECT user_id,id,created_at,gugu_sync.contact_snapshot(c) FROM public.clients c;
    CREATE FUNCTION gugu_sync.capture_contact() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
    DECLARE
      incoming uuid := nullif(current_setting('gugu_sync.contact_id',true),'')::uuid;
      stamp timestamptz := coalesce(nullif(current_setting('gugu_sync.contact_time',true),'')::timestamptz,clock_timestamp());
      body jsonb;
    BEGIN
      IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.user_id <> NEW.user_id) THEN
        UPDATE gugu_sync.contact_sync_objects SET data=NULL, version=version+1, cursor=DEFAULT, operated_at=stamp
          WHERE owner_id=OLD.user_id AND record_id=OLD.id;
        IF TG_OP = 'DELETE' THEN RETURN NULL; END IF;
      END IF;
      body := gugu_sync.contact_snapshot(NEW);
      IF TG_OP = 'UPDATE' AND OLD.user_id = NEW.user_id THEN
        UPDATE gugu_sync.contact_sync_objects SET data=body, version=version+1, cursor=DEFAULT, operated_at=stamp
          WHERE owner_id=NEW.user_id AND record_id=NEW.id AND data IS DISTINCT FROM body;
      ELSE
        INSERT INTO gugu_sync.contact_sync_objects(owner_id,sync_id,record_id,operated_at,data)
          VALUES(NEW.user_id,coalesce(incoming,gen_random_uuid()),NEW.id,stamp,body)
          ON CONFLICT(owner_id,sync_id) DO UPDATE SET record_id=excluded.record_id, data=excluded.data,
            version=contact_sync_objects.version+1, cursor=DEFAULT, operated_at=excluded.operated_at;
      END IF;
      RETURN NULL;
    END $$;
    CREATE FUNCTION gugu_sync.announce_contact() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
    BEGIN
      PERFORM pg_notify('gugu_webhost_sync',NEW.owner_id::text || ':contacts');
      RETURN NULL;
    END $$;
    CREATE TRIGGER contact_changed AFTER INSERT OR UPDATE ON gugu_sync.contact_sync_objects
      FOR EACH ROW EXECUTE FUNCTION gugu_sync.announce_contact();
    ${contactSyncTriggers.join(';')};
  `

export const saasContactSchema = `
  CREATE FUNCTION gugu_saas.lock_workspace_trigger() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
  BEGIN PERFORM pg_advisory_xact_lock(1937338019::bigint); RETURN NULL; END $$;
` + contactSchema.replaceAll('gugu_sync.', 'gugu_saas.').replace('gugu_webhost_sync', 'gugu_saas_sync')
