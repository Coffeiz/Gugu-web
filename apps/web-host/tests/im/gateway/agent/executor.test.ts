import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,rm,readdir,readlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test} from 'node:test'
import {Kysely,PostgresDialect} from 'kysely'
import { resolveImActor } from '@gugu/core/im/access'
import {createHarnessExecutor} from '@gugu/sandbox/executor'
import {createAgentShellSnapshotReader} from '../../../../src/modules/agent/sandbox/snapshot.js'
import {createTerminalWorkspaceMounts} from '../../../../src/modules/terminals/sandbox/mounts.js'
import {createImHarnessExecutorPorts} from '../../../../src/modules/im/gateway/agent/execute.js'
import {context} from '../run-sender.fixtures.js'

const url=process.env.GUGU_IM_GATEWAY_TEST_DATABASE_URL
type Fixture = {pool:import('pg').Pool;db:Kysely<unknown>;root:string;c:ReturnType<typeof context>}
async function fixture(work:(f:Fixture)=>Promise<void>){
 const {Pool}=await import('pg'),schema=`im_exec_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:url}),pool=new Pool({connectionString:url,options:`-c search_path=${schema}`}),db=new Kysely({dialect:new PostgresDialect({pool})}),root=await mkdtemp(join(tmpdir(),'gugu-im-exec-')),c=context()
 try{
  await admin.query(`CREATE SCHEMA "${schema}"`)
  await pool.query(`CREATE TABLE users(id uuid, is_active boolean, account_status text, security_version integer);
   CREATE TABLE user_preferences(user_id uuid, data_json jsonb);
   CREATE TABLE conversation_sessions(id integer,user_id uuid,workspace_id integer,source text DEFAULT 'qq');
   CREATE TABLE filesystem_authorization_grants(user_id uuid,subject_type text,subject_id varchar(64),scope text,permission text,revoked_at timestamptz,expires_at timestamptz);
   CREATE TABLE workspaces(id integer,user_id uuid,name text,kind text,project_id integer,directory_id integer,enabled boolean);
   CREATE TABLE workspace_directories(id integer,user_id uuid,name text,directory_name text,is_default boolean,deleted_at timestamptz);`)
  await pool.query("INSERT INTO users VALUES($1,true,'active',1)",[c.identity.ownerId])
  await pool.query('INSERT INTO conversation_sessions VALUES(91,$1,1)',[c.identity.ownerId])
  await pool.query("INSERT INTO workspaces VALUES(1,$1,'合成工作区','directory',NULL,1,true)",[c.identity.ownerId])
  await pool.query("INSERT INTO workspace_directories VALUES(1,$1,'合成工作区','synthetic',true,NULL)",[c.identity.ownerId])
  for(const key of ['workspace/synthetic','个人文件','项目文件'])await mkdir(join(root,c.identity.ownerId,key),{recursive:true})
  await work({pool,db,root,c})
 }finally{await db.destroy();await pool.end().catch(()=>{});await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
}
const scope=(c:ReturnType<typeof context>)=>({...c.identity,roundId:'synthetic-round',toolCallId:'synthetic-call'})
const request = (command = 'pwd') => ({ id: randomUUID(), command, cwd: '.', timeoutMs: 5000, destructive: false })
const rootfs = process.env.GUGU_BUBBLEWRAP_TEST_ROOTFS
const denied = { code: 'denied' }
function groupActor(role: 'owner' | 'member') {
  return resolveImActor({ ...context('qq').scope, chatType: 'group', chatId: 'synthetic-group',
    botMentioned: true, mentionsOtherBot: false }, () => ({ role, allowedToolNames: null }))
}
function options(f: Fixture) {
  const read = createAgentShellSnapshotReader(f.pool, f.db, async () => ({
    shellEnabled: true, sandboxEnabled: true, sandboxReady: true, ptyReady: true, terminalMode: 'auto',
    shellDangerousEnabled: true, filesystemAuthorizationEnabled: true, networkProfile: 'none',
    egressProxyUrl: undefined, egressProxyError: undefined,
  }))
  return {
    sandbox: { rootfs: rootfs ?? '', read, mounts: createTerminalWorkspaceMounts(f.pool, f.db, f.root) },
    identity: f.c.identity, actor: f.c.actor, authorize: async () => true, enabled: () => true,
  }
}

test('管理员关闭完整用户沙箱授权时，IM 执行器拒绝进入会话授权', async () => {
  const c = context()
  const ports = createImHarnessExecutorPorts({
    identity: c.identity, actor: c.actor, enabled: () => false,
    sandbox: { rootfs: '/', read: async () => assert.fail(), mounts: async () => assert.fail() },
    authorize: async () => assert.fail(),
  })
  await assert.rejects(createHarnessExecutor(ports).execute(scope(c), request()), denied)
})

test('真实 PG 授权表拒绝缺失、过期、撤销、跨 Run、普通群成员及未确认的写操作', { skip: !url }, async () => fixture(async f => {
  const config = options(f)
  const executor = createHarnessExecutor(createImHarnessExecutorPorts(config))
  const attempt = (command?: string) => executor.execute(scope(f.c), request(command))
  await assert.rejects(attempt(), denied)
  await f.pool.query("INSERT INTO filesystem_authorization_grants VALUES($1,'session','91','user_sandbox','read_write',NULL,clock_timestamp()-interval '1 second')", [f.c.identity.ownerId])
  await assert.rejects(attempt(), denied)
  await f.pool.query('UPDATE filesystem_authorization_grants SET expires_at=NULL,revoked_at=clock_timestamp()')
  await assert.rejects(attempt(), denied)
  await f.pool.query('UPDATE filesystem_authorization_grants SET revoked_at=NULL')
  await assert.rejects(executor.execute({ ...scope(f.c), runId: 'forged-run' }, request()), denied)
  await assert.rejects(attempt('rm -rf synthetic'), denied)
  await assert.rejects(attempt('touch synthetic'), denied)
  const limited = createHarnessExecutor(createImHarnessExecutorPorts({ ...config, actor: groupActor('member') }))
  await assert.rejects(limited.execute(scope(f.c), request()), denied)
  await f.pool.query('UPDATE users SET is_active=false')
  await assert.rejects(attempt(), denied)
}))

test('真实 PG 和 Bubblewrap 执行 IM 命令，拒绝重放，取消和授权变化均释放目录句柄', {
  skip: !url || !rootfs || process.platform !== 'linux',
}, async () => fixture(async f => {
  await f.pool.query("INSERT INTO filesystem_authorization_grants VALUES($1,'session','91','user_sandbox','read_write',NULL,NULL)", [f.c.identity.ownerId])
  const opened = async () => {
    const paths: string[] = []
    for (const id of await readdir('/proc/self/fd')) {
      const value = await readlink('/proc/self/fd/' + id).catch(() => '')
      if (value.startsWith(f.root)) paths.push(value)
    }
    return paths.sort()
  }
  const baseline = await opened()
  const config = options(f)
  const ports = createImHarnessExecutorPorts(config)
  const executor = createHarnessExecutor(ports)
  const run = scope(f.c)
  const first = request()
  const result = await executor.execute(run, first)
  assert.equal(result.stdout.trim(), '/workspace/synthetic')
  assert.equal(result.exitCode, 0)
  await assert.rejects(executor.execute(run, first), denied)
  const group = createHarnessExecutor(createImHarnessExecutorPorts({ ...config, actor: groupActor('owner') }))
  assert.equal((await group.execute(run, request())).stdout.trim(), '/workspace/synthetic')
  const issued = await ports.authorize(run, request())
  await assert.rejects(ports.executor.execute(request(), { ...issued }), denied)
  assert.deepEqual(await opened(), baseline)

  const timed = await executor.execute(run, { ...request('sleep 4'), timeoutMs: 250 })
  assert.equal(timed.timedOut, true)
  const cancel = new AbortController()
  const aborted = executor.execute(run, request('sleep 4'), cancel.signal)
  const timer = setTimeout(() => cancel.abort(), 300)
  try { await assert.rejects(aborted, { code: 'cancelled' }) }
  finally { clearTimeout(timer) }
  assert.deepEqual(await opened(), baseline)

  const changed = createHarnessExecutor(createImHarnessExecutorPorts({
    ...config, sandbox: { ...config.sandbox, async mounts(...args) {
      const mount = await config.sandbox.mounts(...args)
      await f.pool.query('UPDATE users SET security_version=security_version+1')
      return mount
    } },
  }))
  await assert.rejects(changed.execute(run, request()), denied)
  assert.deepEqual(await opened(), baseline)
  const slow = request('echo ready; sleep 4')
  const grant = await ports.authorize(run, slow)
  let revoke: Promise<unknown> | undefined
  await assert.rejects(ports.executor.execute(slow, grant, undefined, (stream, chunk) => {
    if (stream === 'stdout' && Buffer.from(chunk).toString().includes('ready'))
      revoke = f.pool.query('UPDATE filesystem_authorization_grants SET revoked_at=clock_timestamp()')
  }), denied)
  assert.ok(revoke)
  await revoke
  assert.deepEqual(await opened(), baseline)
}))
