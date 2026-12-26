import { sql } from 'kysely'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import { expect, test } from 'vitest'
import { createPostgresRuntime } from '../../../src/data/postgres.js'
import { checkRetention } from './retention.contract.js'
const url = process.env.GUGU_CORE_TEST_POSTGRES_URL
if (!url) throw new Error('PG 回归需要显式隔离 GUGU_CORE_TEST_POSTGRES_URL')
test('隔离 PostgreSQL 与 SQLite 使用相同历史维护契约', async () => {
  const schema = `gugu_retention_${randomUUID().replaceAll('-', '')}`, admin = new Pool({ connectionString: url, max: 1 })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const runtime = await createPostgresRuntime({ url, schema })
  try {
    for (const statement of [
      'CREATE TABLE agent_sessions(id int PRIMARY KEY,user_id uuid,title text,title_locked boolean,summary text,source text,context_epoch int,last_message_seq int,execution_state text,active_run_id text,pending_message_count int,created_at timestamp,updated_at timestamp,baseline_message_seq int)',
      'CREATE TABLE agent_messages(id int PRIMARY KEY,session_id int,message_seq int,role text,content text,created_at timestamp,covers_until_seq int,history_anchor_seq int,run_id text)',
      'CREATE TABLE agent_session_pins(id text,session_id int,message_id int,event_id text,pinned_at timestamp)',
      'CREATE TABLE chat_attachments(user_id uuid,message_id int,storage_key text)',
      'CREATE TABLE knowledge_index_entries(owner_user_id uuid,source_type text,source_id text)',
      'CREATE TABLE interaction_prompts(session_id int,user_id uuid,status text,created_at timestamp)',
    ]) await sql.raw(statement).execute(runtime.db)
    const owner = randomUUID()
    const other = randomUUID()
    await sql`INSERT INTO knowledge_index_entries VALUES
      (${owner},'conversation','2'),(${owner},'note','2'),(${other},'conversation','2')`.execute(runtime.db)
    await checkRetention(runtime, owner)
    const indexed = await sql`SELECT owner_user_id,source_type FROM knowledge_index_entries ORDER BY source_type`.execute(runtime.db)
    expect(indexed.rows).toEqual([
      { owner_user_id: other, source_type: 'conversation' },
      { owner_user_id: owner, source_type: 'note' },
    ])
  } finally { await runtime.close(); await admin.query(`DROP SCHEMA "${schema}" CASCADE`); await admin.end() }
})
