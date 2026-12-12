import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { Pool } from 'pg'
import { createPostgresRuntime } from '@gugu/core/data'
import { terminalDirectories } from '../../src/modules/terminals/directories.js'

const url = process.env.GUGU_WEBUI_TEST_DATABASE_URL
test('终端只绑定本人的进行中项目和启用目录，项目完成时只回收直接关联的用户终端', { skip: !url && '需要隔离 PostgreSQL' }, async () => {
  const owner = randomUUID()
  const schema = 'terminal_' + randomUUID().replaceAll('-', '')
  const admin = new Pool({ connectionString: url })
  await admin.query(`CREATE SCHEMA "${schema}"`)
  const pool = new Pool({ connectionString: url, options: '-c search_path=' + schema })
  const runtime = await createPostgresRuntime({ url: url!, schema })
  try {
    await pool.query(`
      CREATE TABLE projects(id integer,user_id uuid,name text,status text,archived boolean DEFAULT false,deleted_at timestamp);
      CREATE TABLE workspace_directories(id integer,user_id uuid,deleted_at timestamp);
      CREATE TABLE workspaces(id serial PRIMARY KEY,user_id uuid,kind text,name text,project_id integer,directory_id integer,
        is_default boolean,enabled boolean,created_at timestamp,updated_at timestamp);
      CREATE TABLE terminal_sessions(id text PRIMARY KEY,owner_id uuid,session_id integer,run_id text,source text,
        mode text DEFAULT 'interactive-pty',workspace_id integer,status text DEFAULT 'idle',name text DEFAULT '终端',
        shell_mode text,network_profile text,last_sequence int,output_chars int,pty_pid int,pty_sandbox_id text,
        pty_cols int,pty_rows int,closed_at timestamp,created_at timestamp DEFAULT now(),updated_at timestamp DEFAULT now());
      CREATE TABLE terminal_events(terminal_id text);
    `)
    await pool.query("INSERT INTO projects(id,user_id,name,status) VALUES(1,$1,'同名','active'),(2,$1,'同名','pending'),(3,$2,'同名','active')", [owner, randomUUID()])
    await pool.query('INSERT INTO workspace_directories VALUES(8,$1,NULL)', [owner])
    await pool.query("INSERT INTO workspaces(user_id,kind,directory_id,enabled) VALUES($1,'directory',8,true)", [owner])
    await pool.query("INSERT INTO terminal_sessions(id,owner_id,source) VALUES('a',$1,'user'),('b',$1,'user'),('c',$1,'agent')", [owner])
    const stops: string[] = []
    const api = terminalDirectories(runtime.db, async (_, id) => { stops.push(id) }, { publishResourceChanged: async () => true })
    for (const value of ['project:2','project:3','workspace:9','/tmp'])
      await assert.rejects(api.bindDirectory(owner, 'a', value, null))
    await assert.rejects(api.bindDirectory(owner, 'c', 'project:1', null))
    assert.deepEqual(stops, [])
    const a = await api.bindDirectory(owner, 'a', 'project:1', null)
    assert.ok(a.workspaceId)
    await pool.query("UPDATE terminal_sessions SET workspace_id=$1 WHERE id='c'", [a.workspaceId])
    const b = await api.bindDirectory(owner, 'b', 'project:1', null)
    assert.equal(b.workspaceId, a.workspaceId)
    await api.bindDirectory(owner, 'b', 'workspace:1', null)
    stops.length = 0
    await pool.query("UPDATE projects SET status='done' WHERE id=1")
    await api.reapProjects()
    await api.reapProjects()
    assert.deepEqual(stops, ['a'])
    assert.deepEqual((await pool.query('SELECT id FROM terminal_sessions ORDER BY id')).rows, [{ id: 'b' }, { id: 'c' }])
  } finally {
    await runtime.close()
    await pool.end()
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    await admin.end()
  }
})
