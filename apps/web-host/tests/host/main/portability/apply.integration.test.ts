import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import { initializeTestDatabase } from '../../../helpers/postgres.js'
import {createServer} from 'node:net'
import {Pool} from 'pg'
import type {LightMyRequestResponse} from 'fastify'
import {startServer} from '../../../../src/main.js'
import {signedUserToken} from '../../../helpers/auth.js'
async function freePort(){const s=createServer();await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const a=s.address();assert.ok(a&&typeof a!=='string');await new Promise<void>(r=>s.close(()=>r()));return a.port}
test('生产导入确认消费一次性能力，增量和替换按用户隔离、幂等入队并支持回滚',async()=>{
 const databaseUrl=process.env.GUGU_WEBUI_TEST_DATABASE_URL;assert.ok(databaseUrl)
 const schema=`apply_main_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:databaseUrl,max:1}),root=await mkdtemp(join(tmpdir(),'apply-main-')),secret='synthetic-apply-host-secret',token='synthetic-import-confirmation-token-1234567890'
 await admin.query(`CREATE SCHEMA "${schema}"`);let host:Awaited<ReturnType<typeof startServer>>|undefined
 const scoped=new URL(databaseUrl);scoped.searchParams.set('options',`-c search_path=${schema} -c jit=off`)
 const pool=new Pool({connectionString:scoped.toString()})
 try{
  await writeFile(join(root,'override.json'),JSON.stringify({storage:{local_path:join(root,'storage')}}))
  const prepared={owner:randomUUID(),other:randomUUID(),jobs:{incremental:randomUUID(),replace:randomUUID()}}
  await initializeTestDatabase(pool,prepared.owner,prepared.other)
  for (const id of Object.values(prepared.jobs)) {
   await pool.query(`INSERT INTO data_import_jobs(id,user_id,mode,status,stage,staging_key,import_token_hash,preview,progress_current,created_at,expires_at,updated_at)
    VALUES ($1,$2,'preflight','preview_ready','preview_ready','synthetic-staging',$3,'{"complete":true}',0,now(),now()+interval '1 day',now())`,
    [id,prepared.owner,createHash('sha256').update(token).digest('hex')])
  }
  host=await startServer({GUGU_WEBUI_DATABASE_URL:scoped.toString(),GUGU_WEBUI_SECRET_KEY:secret,GUGU_CONFIG_OVERRIDE_FILE:join(root,'override.json'),GUGU_WEBUI_HOST:'127.0.0.1',GUGU_WEBUI_PORT:String(await freePort()),GUGU_WEBUI_REDIS_URL:'',STORAGE__LOCAL_PATH:join(root,'storage')})
  const headers={authorization:`Bearer ${signedUserToken(secret,prepared.owner)}`},foreign={authorization:`Bearer ${signedUserToken(secret,prepared.other)}`}
  for(const mode of ['incremental','replace'] as const){
   const url=`/api/v1/data-portability/imports/${prepared.jobs[mode]}/apply`,payload={mode,import_token:token,idempotency_key:`synthetic-${mode}-apply`}
   assert.equal((await host.app.inject({method:'POST',url,payload})).statusCode,401);assert.equal((await host.app.inject({method:'POST',url,payload,headers:foreign})).statusCode,404)
   assert.equal((await host.app.inject({method:'POST',url,payload:{...payload,import_token:'bad'},headers})).statusCode,422)
   assert.equal((await host.app.inject({method:'POST',url,payload:{...payload,import_token:'wrong-token-with-at-least-32-chars'},headers})).statusCode,403)
   const response:LightMyRequestResponse=await host.app.inject({method:'POST',url,payload,headers});assert.equal(response.statusCode,202,response.body);assert.equal(response.json().mode,mode);assert.equal(response.json().status,'queued');assert.doesNotMatch(response.body,/import_token|staging_key|encrypted_data_key/)
   assert.deepEqual((await host.app.inject({method:'POST',url,payload,headers})).json(),response.json())
   const stored=(await pool.query('SELECT user_id,mode,status,import_token_hash FROM data_import_jobs WHERE id=$1',[prepared.jobs[mode]])).rows[0]
   assert.deepEqual(stored,{user_id:prepared.owner,mode,status:'queued',import_token_hash:null})
   // 模拟执行器提交完成态，验证回滚入口只接受已完成且具有有效快照的任务。
   await pool.query("UPDATE data_import_jobs SET status='completed',rollback_key='synthetic-snapshot',rollback_expires_at=now()+interval '1 day' WHERE id=$1",[prepared.jobs[mode]])
  }
  const version=(await admin.query(`SELECT security_version FROM "${schema}".users WHERE id=$1`,[prepared.owner])).rows[0].security_version,ownerHeaders={authorization:`Bearer ${signedUserToken(secret,prepared.owner,version)}`}
  const url=`/api/v1/data-portability/imports/${prepared.jobs.replace}/rollback`,payload={idempotency_key:'synthetic-production-rollback'}
  assert.equal((await host.app.inject({method:'POST',url,payload})).statusCode,401);assert.equal((await host.app.inject({method:'POST',url,payload,headers:foreign})).statusCode,404)
  const response=await host.app.inject({method:'POST',url,payload,headers:ownerHeaders});assert.equal(response.statusCode,202,response.body);assert.equal(response.json().mode,'rollback');assert.deepEqual((await host.app.inject({method:'POST',url,payload,headers:ownerHeaders})).json(),response.json())
  assert.deepEqual((await pool.query('SELECT user_id,mode,status,source_job_id FROM data_import_jobs WHERE id=$1',[response.json().id])).rows[0],
   {user_id:prepared.owner,mode:'rollback',status:'queued',source_job_id:prepared.jobs.replace})
 }finally{await host?.close();await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
})
