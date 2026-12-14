import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,rm,writeFile,chmod} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import { initializeTestDatabase } from '../../../helpers/postgres.js'
import {createRedisScheduledTaskCommands} from '../../../../src/adapters/cache/redis-events.js'
import {createServer} from 'node:net'
import type {LightMyRequestResponse} from 'fastify'
import {Pool} from 'pg'
import {startServer} from '../../../../src/main.js'
import {signedUserToken} from '../../../helpers/auth.js'
const databaseUrl=process.env.GUGU_WEBUI_TEST_DATABASE_URL,redisUrl=process.env.GUGU_WEBUI_TEST_REDIS_URL

test('生产四条感知API消费Redis 反思事件与Local文档，管理员隔离、权限和Redis错误脱敏', {skip:(!databaseUrl||!redisUrl)&&'需要隔离PG/Redis'},async()=>{
 const schema=`recent_host_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:databaseUrl,max:1}),root=await mkdtemp(join(tmpdir(),'gugu-recent-misread-'))
 await admin.query(`CREATE SCHEMA "${schema}"`)
 const scoped=new URL(databaseUrl!);scoped.searchParams.set('options',`-c search_path=${schema}`)
 const pool=new Pool({connectionString:scoped.toString(),max:2}),owner=randomUUID(),developer=randomUUID(),secret='synthetic-recent-misread-secret',redisScoped=new URL(redisUrl!)
 redisScoped.pathname='/13'
 let host:Awaited<ReturnType<typeof startServer>>|undefined,published=false
 const env={GUGU_CONFIG_OVERRIDE_FILE:join(root,'config.json'),TEST_STORAGE:join(root,'storage')}
 const command=createRedisScheduledTaskCommands(redisScoped.toString())
 async function launch(redis:string){
  const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));const address=socket.address();assert.ok(address&&typeof address!=='string');await new Promise<void>(resolve=>socket.close(()=>resolve()))
  return startServer({GUGU_WEBUI_DATABASE_URL:scoped.toString(),GUGU_WEBUI_SECRET_KEY:secret,GUGU_CONFIG_OVERRIDE_FILE:env.GUGU_CONFIG_OVERRIDE_FILE,GUGU_WEBUI_HOST:'127.0.0.1',GUGU_WEBUI_PORT:String(address.port),GUGU_WEBUI_REDIS_URL:redis,STORAGE__LOCAL_PATH:env.TEST_STORAGE,ADMIN_USERNAME:'synthetic-admin',ADMIN_PASSWORD:'synthetic-password'})
 }
 async function login(){
  const response:LightMyRequestResponse=await host!.app.inject({method:'POST',url:'/api/v1/admin/auth/login',payload:{username:'synthetic-admin',password:'synthetic-password'}})
  assert.equal(response.statusCode,200);return {authorization:`Bearer ${response.json().access_token}`}
 }
 try{
  await initializeTestDatabase(pool)
  for(const [id,isDev,name] of [[owner,false,'小北'],[developer,true,'小月']])await pool.query("INSERT INTO users(id,username,email,hashed_password,is_active,account_status,security_version,is_developer,created_at) VALUES($1,$2,$3,'synthetic',true,'active',1,$4,clock_timestamp())",[id,name,`${id}@example.invalid`,isDev])
  await writeFile(env.GUGU_CONFIG_OVERRIDE_FILE,'{}')
  host=await launch(redisScoped.toString())
  const url='/api/v1/admin/perception/misread/recent'
  assert.equal((await host.app.inject(url)).statusCode,401)
  assert.equal((await host.app.inject({url,headers:{authorization:`Bearer ${signedUserToken(secret,owner)}`}})).statusCode,403)
  const exportUrl='/api/v1/admin/perception/export'
  const statsUrl='/api/v1/admin/perception'
  const markdownUrl='/api/v1/admin/perception/misread/export'
  assert.equal((await host.app.inject(markdownUrl)).statusCode,401)
  assert.equal((await host.app.inject({url:markdownUrl,headers:{authorization:`Bearer ${signedUserToken(secret,owner)}`}})).statusCode,403)
  assert.equal((await host.app.inject(statsUrl)).statusCode,401)
  assert.equal((await host.app.inject({url:statsUrl,headers:{authorization:`Bearer ${signedUserToken(secret,owner)}`}})).statusCode,403)
  assert.equal((await host.app.inject(exportUrl)).statusCode,401)
  assert.equal((await host.app.inject({url:exportUrl,headers:{authorization:`Bearer ${signedUserToken(secret,owner)}`}})).statusCode,403)
  const headers=await login()
  assert.deepEqual((await host.app.inject({url,headers})).json(),{total:0,cases:[]})
  assert.equal((await host.app.inject({url:statsUrl,headers})).json().active_users,0)
  assert.match((await host.app.inject({url:markdownUrl,headers})).body,/暂无/)
  const keys=['perc:misread_cases','perc:events']
  const cases=[developer,owner].map((id,index)=>({u:id.slice(0,8),miss:{pattern:index?'情绪当任务':'潜台词漏读'}}))
  const events=cases.map(({u},index)=>({t:'perc',u,ts:Math.floor(Date.now()/1000)-2+index,intent:'查询'}))
  const markdownBody='# 错读反思记录\n\n合成错读案例'
  await mkdir(join(env.TEST_STORAGE,'_analytics'),{recursive:true})
  await writeFile(join(env.TEST_STORAGE,'_analytics','misread.md'),markdownBody)
  const seeded=await command.eval("if redis.call('exists',KEYS[1],KEYS[2])~=0 then return 0 end;redis.call('rpush',KEYS[1],ARGV[1],ARGV[2]);redis.call('rpush',KEYS[2],ARGV[4],ARGV[3]);return 1",2,...keys,...[...cases,...events].map(item=>JSON.stringify(item)))
  assert.equal(Number(seeded),1,'仅使用空的隔离测试键')
  published=true
  const plain:LightMyRequestResponse=await host.app.inject({url,headers}),filtered:LightMyRequestResponse=await host.app.inject({url:url+'?exclude_dev=true',headers})
  assert.equal(plain.statusCode,200);assert.deepEqual(plain.json(),{total:2,cases})
  assert.equal(filtered.statusCode,200);assert.deepEqual(filtered.json(),{total:1,cases:[cases[1]]})
  assert.doesNotMatch(plain.body,new RegExp(`${owner}|${developer}|synthetic-private-input`))
  const download:LightMyRequestResponse=await host.app.inject({url:exportUrl,headers})
  assert.equal(download.statusCode,200);assert.deepEqual(download.json(),events)
  assert.equal(download.body,JSON.stringify(events,null,1))
  assert.equal(download.headers['content-disposition'],'attachment; filename="perception_events_allh.json"')
  assert.equal(download.headers['content-type'],'application/json; charset=utf-8')
  assert.doesNotMatch(download.body,new RegExp(`${owner}|${developer}|synthetic-private-input`))
  assert.deepEqual((await host.app.inject({url:exportUrl+'?hours=1',headers})).json(),events)
  assert.deepEqual((await host.app.inject({url:exportUrl+'?hours=-1',headers})).json(),[])
  assert.equal((await host.app.inject({url:exportUrl+'?hours=bad',headers})).statusCode,422)
  const statistics:LightMyRequestResponse=await host.app.inject({url:statsUrl,headers})
  assert.equal(statistics.statusCode,200);assert.equal(statistics.json().active_users,2);assert.equal(statistics.json().perc_total,2)
  assert.equal((await host.app.inject({url:statsUrl+'?exclude_dev=true',headers})).json().active_users,1)
  const huge='9'.repeat(400),noActive:LightMyRequestResponse=await host.app.inject({url:statsUrl+'?min_events='+huge,headers})
  assert.equal(noActive.statusCode,200);assert.match(noActive.body,new RegExp('"min_events":'+huge));assert.equal(noActive.json().active_users,0)
  for(const query of ['?rate_hi=nan','?ambig_hi=inf','?hours='+huge,'?limit='+huge])assert.equal((await host.app.inject({url:statsUrl+query,headers})).statusCode,500)
  assert.equal((await host.app.inject({url:statsUrl+'?rate_hi=1.',headers})).statusCode,200)
  const markdown:LightMyRequestResponse=await host.app.inject({url:markdownUrl,headers})
  assert.equal(markdown.statusCode,200);assert.equal(markdown.body,markdownBody)
  assert.equal(markdown.headers['content-type'],'text/markdown; charset=utf-8')
  assert.equal(markdown.headers['content-disposition'],'attachment; filename="misread_reflections.md"')
  const markdownDirectory=join(env.TEST_STORAGE,'_analytics');await chmod(markdownDirectory,0)
  try{
   const denied:LightMyRequestResponse=await host.app.inject({url:markdownUrl,headers})
   assert.equal(denied.statusCode,500);assert.doesNotMatch(denied.body,/EACCES|_analytics|misread.md|gugu-recent/)
  }finally{await chmod(markdownDirectory,0o700)}
  await pool.query('UPDATE users SET is_developer=false WHERE id=$1',[developer])
  assert.equal((await host.app.inject({url:url+'?exclude_dev=true',headers})).json().total,2)
  assert.equal((await host.app.inject({url:statsUrl+'?exclude_dev=true',headers})).json().active_users,2)
  assert.equal((await host.app.inject({url:url+'?n=bad',headers})).statusCode,422)
  await command.eval("return redis.call('set',KEYS[1],'synthetic-wrongtype')",1,keys[0]!)
  const failure:LightMyRequestResponse=await host.app.inject({url,headers})
  assert.equal(failure.statusCode,500);assert.doesNotMatch(failure.body,/WRONGTYPE|synthetic-wrongtype|redis|perc:misread_cases/i)
  await command.eval("return redis.call('set',KEYS[1],'synthetic-wrongtype')",1,keys[1]!)
  const exportFailure:LightMyRequestResponse=await host.app.inject({url:exportUrl,headers})
  assert.equal(exportFailure.statusCode,500);assert.doesNotMatch(exportFailure.body,/WRONGTYPE|synthetic-wrongtype|redis|perc:events/i)
  const statsFailure:LightMyRequestResponse=await host.app.inject({url:statsUrl,headers})
  assert.equal(statsFailure.statusCode,500);assert.doesNotMatch(statsFailure.body,/WRONGTYPE|synthetic-wrongtype|redis|perc:events/i)
  await host.close();host=undefined
  host=await launch('');const noRedisHeaders=await login()
  assert.equal((await host.app.inject({url,headers:noRedisHeaders})).statusCode,503)
  assert.equal((await host.app.inject({url:exportUrl,headers:noRedisHeaders})).statusCode,503)
  assert.equal((await host.app.inject({url:statsUrl,headers:noRedisHeaders})).statusCode,503)
  assert.equal((await host.app.inject({url:markdownUrl,headers:noRedisHeaders})).body,markdownBody)
 }finally{await host?.close();if(published)await command.eval("return redis.call('del',KEYS[1],KEYS[2])",2,'perc:misread_cases','perc:events');await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
})
