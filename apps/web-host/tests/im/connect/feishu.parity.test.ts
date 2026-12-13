import { initializeImDatabase, readGatewayCredentials, checkExpiry } from '../../helpers/im.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {registerFeishuConnectRoutes} from '../../../src/modules/im/connect/platforms/feishu/index.js'
import {randomUUID,randomBytes,createHash} from 'node:crypto'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createServer} from 'node:https'
import {Pool} from 'pg'
import {createPostgresRuntime} from '../../../../../packages/core/src/data/postgres.js'
import {createFeishuConnector} from '../../../src/modules/im/connect/platforms/feishu/index.js'
import {NodeProviderTransport} from '../../../../../packages/core/src/agent/providers/transport/node.js'
import {createRedisExpiringValueStore,createRedisFeishuReachWriter} from '../../../src/adapters/cache/redis-events.js'
import {encryptEncryptedString,decryptEncryptedString} from '../../../src/adapters/security/encrypted-string.js'
import {temporarySmtp} from '../../admin/fixtures/temporary-smtp.js'
test('飞书设备授权实际TLS/Redis/PG：owner、等待/拒绝/过期、密钥更新、owner绑定及 reach消费',async()=>{
 const url=process.env.GUGU_WEBUI_TEST_DATABASE_URL,redisUrl=process.env.GUGU_WEBUI_TEST_REDIS_URL;assert.ok(url);assert.ok(redisUrl)
 const schema=`feishu_connect_${randomUUID().replaceAll('-','')}`,owner=randomUUID(),other=randomUUID(),secret='synthetic-feishu-connect-key',root=await mkdtemp(join(tmpdir(),'feishu-connect-')),smtp=await temporarySmtp(root),path=join(root,'override.json'),admin=new Pool({connectionString:url,max:1});await admin.query(`CREATE SCHEMA "${schema}"`)
 const pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:3}),runtime=await createPostgresRuntime({url,schema});await writeFile(path,JSON.stringify({secret_key:secret,im:{feishu:true}}));await initializeImDatabase(pool,owner,other)
 let response:Record<string,unknown>={error:'authorization_pending'},limited=false,redirect=false;const requests:{action:string;device:string|null}[]=[]
 const portal=createServer({key:await readFile(join(root,'key.pem')),cert:await readFile(smtp.cert)},async(req,res)=>{let raw='';for await(const chunk of req)raw+=chunk;const fields=new URLSearchParams(raw),action=fields.get('action')!;requests.push({action,device:fields.get('device_code')});res.setHeader('content-type','application/json');if(redirect){res.writeHead(302,{location:'/credentials'});res.end('synthetic-secret');return}if(limited){res.writeHead(429);res.end('{}');return}if(action==='init')res.end(JSON.stringify({supported_auth_methods:['client_secret']}));else if(action==='begin')res.end(JSON.stringify({device_code:'synthetic-device-code',verification_uri_complete:'https://example.test/verify?existing=1'}));else{if(response.error)res.statusCode=400;res.end(JSON.stringify(response))}})
 await new Promise<void>(r=>portal.listen(0,'127.0.0.1',r));const addr=portal.address();assert.ok(addr&&typeof addr!=='string');const base=`https://127.0.0.1:${addr.port}`,transport=new NodeProviderTransport({allowLocal:true,environment:()=>({SSL_CERT_FILE:smtp.cert})}),store=createRedisExpiringValueStore(redisUrl),reach=createRedisFeishuReachWriter(redisUrl),keys:string[]=[];let current='',notifications=0
 const connect=createFeishuConnector(runtime.db,{transport,store,portalBase:base,allowLocal:true,generateId:()=>randomBytes(16).toString('base64url'),encrypt:value=>encryptEncryptedString(secret,value),platforms:()=>['feishu'],saveReach:reach,publishChanged:async who=>{assert.equal(who,owner);assert.ok(await store.get('feishuconnect:'+current));notifications++}})
 const app=Fastify();registerFeishuConnectRoutes(app,{requireUser:async()=>{},ownerIdFromRequest:()=>owner,connect})
 async function start(){const response=await app.inject({method:'POST',url:'/api/v1/me/feishu/connect'});assert.equal(response.statusCode,200,response.body);const value=response.json();current=value.poll_id;keys.push('feishuconnect:'+current);return value}
 try{
  const begun=await start();assert.equal(begun.scan_url,'https://example.test/verify?existing=1&source=Gugu');assert.equal(begun.scan_url.includes('synthetic-device-code'),false);assert.equal(JSON.parse((await store.get(keys[0]!))!).device_code,'synthetic-device-code')
  const before=requests.length;await assert.rejects(connect.poll(other,current),(error:any)=>error.statusCode===403);assert.equal(requests.length,before)
  assert.deepEqual(await connect.poll(owner,current),{status:'waiting'});response={error:'slow_down'};assert.deepEqual(await connect.poll(owner,current),{status:'waiting'})
  response={error:'access_denied'};assert.deepEqual(await connect.poll(owner,current),{status:'fail',reason:'用户拒绝了授权'});assert.equal(await store.get(keys[0]!),null)
  await start();response={error:'expired_token'};assert.deepEqual(await connect.poll(owner,current),{status:'expired'})
  await start();response={client_id:'synthetic-feishu-app',client_secret:'synthetic-feishu-secret',user_info:{open_id:'synthetic-open-id'}}
  const httpResult=await app.inject({method:'GET',url:'/api/v1/me/feishu/connect/'+current});assert.equal(httpResult.statusCode,200,httpResult.body);const result=httpResult.json();assert.equal(result.status,'success');assert.equal(notifications,1);assert.equal(await store.get(keys.at(-1)!),null)
  const row=(await pool.query("SELECT * FROM user_bots WHERE user_id=$1 AND platform='feishu'",[owner])).rows[0];assert.equal(row.feishu_group_chat_enabled,true);assert.equal(row.owner_platform_user_id,'synthetic-open-id');assert.ok(row.owner_bound_at);assert.match(row.app_secret,/^gcm1:/);assert.equal(decryptEncryptedString(secret,row.app_secret),'synthetic-feishu-secret')
  const reachValue=JSON.parse((await store.get(`imreach:${owner}:feishu`))!);assert.deepEqual(reachValue,{platform:'feishu',channel_id:String(row.id),chat_id:null,puid:'synthetic-open-id',context_token:''});assert.equal(await store.get(`imreach:${owner}`),JSON.stringify(reachValue))
  assert.equal((await readGatewayCredentials(pool,secret,owner,'feishu')).appSecret,'synthetic-feishu-secret');await checkExpiry(redisUrl,`imreach:${owner}:feishu`,90*86400)
  await pool.query('UPDATE user_bots SET enabled=false WHERE id=$1',[row.id]);await start()
  await pool.query("CREATE FUNCTION fail_feishu_owner_bind() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic bind failure'; END $$;CREATE TRIGGER fail_feishu_owner_bind BEFORE UPDATE OF owner_platform_user_id ON user_bots FOR EACH ROW EXECUTE FUNCTION fail_feishu_owner_bind()")
  await assert.rejects(connect.poll(owner,current));assert.equal((await pool.query('SELECT enabled FROM user_bots WHERE id=$1',[row.id])).rows[0].enabled,true,'owner绑定失败时凭据第一阶段已经提交');assert.ok(await store.get(keys.at(-1)!));assert.equal(notifications,1)
  await pool.query('DROP TRIGGER fail_feishu_owner_bind ON user_bots');assert.equal((await connect.poll(owner,current)).bot!.id,row.id);assert.equal((await pool.query("SELECT count(*)::int AS n FROM user_bots WHERE platform='feishu'")).rows[0].n,1);assert.equal((await pool.query("SELECT context_epoch FROM conversation_sessions WHERE user_id=$1 AND source='feishu'",[owner])).rows[0].context_epoch,6)
  limited=true;await assert.rejects(connect.start(owner),(error:any)=>error.statusCode===429);limited=false;redirect=true;await assert.rejects(connect.start(owner));assert.equal(requests.some(req=>req.action===null),false)
 }finally{await app.close();for(const key of [...keys,`imreach:${owner}:feishu`,`imreach:${owner}`,`imreach:${other}:feishu`,`imreach:${other}`])await store.delete(key);await transport.close();await new Promise<void>(r=>portal.close(()=>r()));await smtp.close();await runtime.close();await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
})
