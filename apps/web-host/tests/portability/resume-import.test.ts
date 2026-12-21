import { createDataImportApplier } from '@gugu/core/data-portability/apply-import'
import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import { initializeTestDatabase } from '../helpers/postgres.js'
import {Pool} from 'pg'
import Fastify from 'fastify'
import {createDataImportResumer} from '@gugu/core/data-portability/resume-import'
import { registerDataImportResumeRoute } from '../../src/modules/data-portability/imports.js'
import {withPostgresTransaction} from '../../src/adapters/database/postgres-transaction.js'
const databaseUrl=process.env.GUGU_WEBUI_TEST_DATABASE_URL
const hash=(value:string)=>createHash('sha256').update(value).digest('hex')

test('预检恢复真实PG轮换/并发/回滚，导入服务拒绝旧token并验证消费新token', {skip:(!databaseUrl)&&'需要隔离PG'},async()=>{
 const schema=`resume_import_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:databaseUrl,max:1})
 await admin.query(`CREATE SCHEMA "${schema}"`)
 const pool=new Pool({connectionString:databaseUrl,options:`-c search_path=${schema}`,max:4}),owner=randomUUID(),other=randomUUID(),job=randomUUID(),oldToken=randomBytes(32).toString('base64url')
 try{
  await initializeTestDatabase(pool,owner,other)
  const insert=async(id:string)=>pool.query("INSERT INTO data_import_jobs(id,user_id,mode,status,stage,staging_key,import_token_hash,preview,progress_current,created_at,expires_at,updated_at) VALUES($1,$2,'preflight','preview_ready','preview_ready','synthetic-encrypted-staging',$3,'{\"complete\":true,\"conflicts\":{\"total\":0}}'::json,0,'2026-11-15T01:00:00.123456Z',clock_timestamp()+interval '1 hour',clock_timestamp())",[id,owner,hash(oldToken)])
  await insert(job)
  const resume=createDataImportResumer(work=>withPostgresTransaction(pool,client=>work((sql,values)=>client.query(sql,values))),(sql,values)=>pool.query(sql,values),{token:()=>randomBytes(32).toString('base64url'),hash})
  await assert.rejects(()=>resume(other,job),/找不到此导入任务/)
  const result=await resume(owner,job)
  assert.match(result.import_token,/^[A-Za-z0-9_-]{43}$/);assert.notEqual(result.import_token,oldToken)
  assert.equal(result.status,'preview_ready');assert.equal(result.created_at,'2026-11-15T01:00:00.123456+00:00')
  assert.doesNotMatch(JSON.stringify(result),/staging_key|import_token_hash|synthetic-encrypted/)
  assert.equal((await pool.query('SELECT import_token_hash FROM data_import_jobs WHERE id=$1',[job])).rows[0].import_token_hash,hash(result.import_token))
  const concurrent=await Promise.all([resume(owner,job),resume(owner,job)])
  const currentHash=(await pool.query('SELECT import_token_hash FROM data_import_jobs WHERE id=$1',[job])).rows[0].import_token_hash
  assert.notEqual(concurrent[0]!.import_token,concurrent[1]!.import_token)
  assert.equal(concurrent.filter(value=>hash(value.import_token)===currentHash).length,1)
  const current=concurrent.find(value=>hash(value.import_token)===currentHash)!
  for(const change of ["mode='incremental'","status='queued'","staging_key=NULL","preview='{}'::json","expires_at=NULL","expires_at=clock_timestamp()-interval '1 second'"]){
   const invalid=randomUUID();await insert(invalid);await pool.query(`UPDATE data_import_jobs SET ${change} WHERE id=$1`,[invalid]);await assert.rejects(()=>resume(owner,invalid),/此预检任务已过期或不能继续/)
   assert.equal((await pool.query('SELECT import_token_hash FROM data_import_jobs WHERE id=$1',[invalid])).rows[0].import_token_hash,hash(oldToken));await pool.query('DELETE FROM data_import_jobs WHERE id=$1',[invalid])
  }
  const rollback=randomUUID();await insert(rollback)
  await pool.query(`CREATE FUNCTION fail_resume() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id='${rollback}' THEN RAISE EXCEPTION 'synthetic update failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_resume BEFORE UPDATE ON data_import_jobs FOR EACH ROW EXECUTE FUNCTION fail_resume()`)
  await assert.rejects(()=>resume(owner,rollback));assert.equal((await pool.query('SELECT import_token_hash FROM data_import_jobs WHERE id=$1',[rollback])).rows[0].import_token_hash,hash(oldToken))
  const apply=createDataImportApplier(work=>withPostgresTransaction(pool,c=>work((sql,args)=>c.query(sql,args))),(sql,args)=>pool.query(sql,args),{verify:(plain,expected)=>hash(plain)===expected})
  await assert.rejects(apply(owner,job,'incremental',oldToken,'synthetic-test-key'),/导入确认令牌无效/)
  const applied=await apply(owner,job,'incremental',current.import_token,'synthetic-test-key')
  assert.equal(applied.status,'queued')
  assert.equal((await pool.query('SELECT import_token_hash FROM data_import_jobs WHERE id=$1',[job])).rows[0].import_token_hash,null)
  assert.equal((await pool.query('SELECT staging_key FROM data_import_jobs WHERE id=$1',[job])).rows[0].staging_key,'synthetic-encrypted-staging')
  await assert.rejects(()=>resume(owner,job),/此预检任务已过期或不能继续/)
 }finally{await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end()}
})

test('恢复HTTP仅认证owner并成功no-store，不把token写入列表或错误',async()=>{
 const app=Fastify(),owner=randomUUID(),job=randomUUID();let calls=0
 registerDataImportResumeRoute(app,request=>{if(request.headers.authorization!=='user')throw Object.assign(new Error('未认证'),{statusCode:401});return {id:owner} as never},async(user,id)=>{calls++;assert.equal(user,owner);assert.equal(id,job);return {id:job,import_token:'synthetic-new-token'} as never})
 try{
  const path=`/api/v1/data-portability/imports/${job}/resume`,headers={authorization:'user'}
  assert.equal((await app.inject({method:'POST',url:path})).statusCode,401);assert.equal(calls,0)
  assert.equal((await app.inject({method:'POST',url:'/api/v1/data-portability/imports/bad/resume',headers})).statusCode,422)
  const result=await app.inject({method:'POST',url:path+'?user_id=foreign',headers});assert.equal(result.statusCode,200);assert.equal(result.headers['cache-control'],'no-store');assert.equal(result.json().import_token,'synthetic-new-token');assert.equal(calls,1)
 }finally{await app.close()}
})
