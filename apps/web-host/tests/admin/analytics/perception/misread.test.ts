import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import { initializeTestDatabase } from '../../../helpers/postgres.js'
import {Pool} from 'pg'
import Fastify from 'fastify'
import {createPostgresRuntime} from '@gugu/core/data'
import {createAdminMisreadReader} from '@gugu/core/perception-recent-misread'
import {registerAdminRecentMisreadRoute} from '../../../../src/modules/admin/perception.js'
import {installHttpErrorHandler} from '../../../../src/http/errors.js'
const databaseUrl=process.env.GUGU_WEBUI_TEST_DATABASE_URL

test('最近错读先限制原始Redis列表再跳坏JSON，开发者前缀过滤只超采200并读取真实用户表', {skip:!databaseUrl&&'需要隔离 PostgreSQL'},async()=>{
 const schema=`misread_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:databaseUrl,max:1})
 await admin.query(`CREATE SCHEMA "${schema}"`)
 const pool=new Pool({connectionString:databaseUrl,options:`-c search_path=${schema}`,max:2}),runtime=await createPostgresRuntime({url:databaseUrl!,schema}),developer=randomUUID(),owner=randomUUID()
 try{
  await initializeTestDatabase(pool)
  for(const [id,isDev] of [[developer,true],[owner,false]])await pool.query("INSERT INTO users(id,username,email,hashed_password,is_active,account_status,security_version,is_developer,created_at) VALUES($1,$3,$4,'synthetic',true,'active',1,$2,clock_timestamp())",[id,isDev,String(id),`${id}@example.invalid`])
  const raw=['{',JSON.stringify({u:developer.slice(0,8),miss:{pattern:'潜台词漏读'},sequence:1}),JSON.stringify({u:owner.slice(0,8),miss:{pattern:'情绪当任务'},sequence:2}),...Array.from({length:198},(_,i)=>JSON.stringify({u:developer.slice(0,8),sequence:i+3})),JSON.stringify({u:'outside!',sequence:201})]
  const read=createAdminMisreadReader(runtime.db,async(key,start,stop)=>{assert.equal(key,'perc:misread_cases');assert.equal(start,0);return raw.slice(start,stop+1)})
  const scenarios=[{}, {n:1},{n:2},{n:3},{n:0},{n:-5},{n:300},{n:2,excludeDev:true},{n:200,excludeDev:true}]
  const totals=[29,0,1,2,29,0,199,1,1]
  for(const [index,query] of scenarios.entries()){
   const result=await read(query)
   assert.equal(result.total,totals[index])
   if(query.excludeDev)assert.deepEqual(result.cases,[JSON.parse(raw[2]!)])
  }
  assert.equal((await read({n:200,excludeDev:true})).total,1)
  await pool.query('UPDATE users SET is_developer=false WHERE id=$1',[developer]);assert.equal((await read({n:3,excludeDev:true})).total,3)
  const unavailable=createAdminMisreadReader(runtime.db,async()=>{throw new Error('synthetic Redis failure')})
  await assert.rejects(()=>unavailable({}),/synthetic Redis failure/)
  const scalars=createAdminMisreadReader(runtime.db,async()=>['null','[]','false','42','"合成标量"'])
  assert.deepEqual(await scalars({}),{total:5,cases:[null,[],false,42,'合成标量']})
  await assert.rejects(()=>scalars({excludeDev:true}),/错读案例记录格式无效/)
 }finally{await runtime.close();await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end()}
})

test('管理员查询参数边界，无Redis503且后端失败脱敏',async()=>{
 const queries=['','?n=0','?n=-1','?n=300','?n=1.0','?n=1_0','?n=1_0.00','?n=1.0_0','?n=%C2%851%C2%85','?n=%EF%BB%BF1','?n=999999999999999999999999','?n=2&n=3','?n=bad','?n=1.2','?n=1e2','?n=１２','?exclude_dev=yes','?exclude_dev=OFF','?exclude_dev=%20true%20','?exclude_dev=bad','?exclude_dev=false&exclude_dev=true']
  const counts=[30,30,1,200,1,10,10,null,1,null,200,3,null,null,null,null,30,30,null,null,30]
 let calls=0,available=true,fail=false
 const app=Fastify();installHttpErrorHandler(app)
 registerAdminRecentMisreadRoute(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')return reply.code(req.headers.authorization?403:401).send({detail:'拒绝访问'})},available:()=>available,read:async({n=30}={})=>{calls++;if(fail)throw new Error('/tmp/synthetic-secret token=syntheticsecretvalue');const count=Math.max(1,Math.min(n||30,200));return {total:count,cases:Array.from({length:count},(_,index)=>({index}))}}})
 try{
  const url='/api/v1/admin/perception/misread/recent',headers={authorization:'admin'}
  assert.equal((await app.inject(url)).statusCode,401);assert.equal((await app.inject({url,headers:{authorization:'user'}})).statusCode,403);assert.equal(calls,0)
  for(const [index,query] of queries.entries()){
   const response=await app.inject({url:url+query,headers});const count=counts[index];assert.equal(response.statusCode,count===null?422:200,query)
   if(count!=null)assert.deepEqual(response.json(),{total:count,cases:Array.from({length:count},(_,index)=>({index}))})
  }
  available=false;assert.equal((await app.inject({url,headers})).statusCode,503)
  available=true;fail=true;const failure=await app.inject({url,headers});assert.equal(failure.statusCode,500);assert.doesNotMatch(failure.body,/syntheticsecretvalue|synthetic-secret/)
 }finally{await app.close()}
})
