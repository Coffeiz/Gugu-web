import { initializeImDatabase } from '../../helpers/im.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID,createHash} from 'node:crypto'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {Pool} from 'pg'
import {createPostgresRuntime} from '../../../../../packages/core/src/data/postgres.js'
import {createQqBotCreator} from '../../../../../packages/core/src/im/user-bot-create.js'
import {createUserBotUpdater} from '../../../../../packages/core/src/im/user-bot-update.js'
import {encryptEncryptedString,decryptEncryptedString} from '../../../src/adapters/security/encrypted-string.js'
test('Bot更新真实PG保留掩码密钥、隔离owner、归一化群权限，验证失败无副作用并序列化版本',async()=>{
 const url=process.env.GUGU_WEBUI_TEST_DATABASE_URL;assert.ok(url)
 const schema=`bot_update_${randomUUID().replaceAll('-','')}`,admin=new Pool({connectionString:url,max:1}),root=await mkdtemp(join(tmpdir(),'bot-update-')),owner=randomUUID(),other=randomUUID(),secret='synthetic-bot-update-secret';await admin.query(`CREATE SCHEMA "${schema}"`)
 const pool=new Pool({connectionString:url,options:`-c search_path=${schema}`,max:4}),runtime=await createPostgresRuntime({url,schema}),path=join(root,'override.json')
 try{
  await writeFile(path,JSON.stringify({secret_key:secret,im:{qq:true}}));await initializeImDatabase(pool,owner,other)
  const encrypt=(v:string)=>encryptEncryptedString(secret,v),decrypt=(v:string)=>decryptEncryptedString(secret,v),create=createQqBotCreator(runtime.db,{encrypt,decrypt,platforms:()=>['qq'],publishChanged:async()=>{}}),bot=await create(owner,{app_id:'old-app',app_secret:'original-secret'})
  const otherBot=await create(other,{app_id:'old-app',app_secret:'original-secret'});await pool.query('UPDATE conversation_sessions SET context_epoch=4 WHERE user_id=$1',[other])
  const actions=[{group_attention_mode:'active',group_response_mode:'reply_mentions'},{group_response_mode:'reply_all'},{group_allowed_tools:['web_search','similar_image_search','web_search']},{private_message_format:'markdown',private_streaming_enabled:true},{private_message_format:'compat'},{private_streaming_enabled:true},{group_response_mode:'invalid',name:'must-rollback'},{group_chat_enabled:true},{feishu_group_chat_enabled:true},{app_id:' next ',app_secret:'ori••••••et',name:''},{app_secret:' replacement-secret '},{app_secret:'  '},{enabled:null,group_memory_enabled:null},{group_requires_at:false,group_read_enabled:true}]
  const updateOther=createUserBotUpdater(runtime.db,{encrypt,decrypt,publishChanged:async()=>{}}),actual=[]
  for(const action of actions){let body:Record<string,unknown>,status:number;try{const value=await updateOther(other,otherBot.id as number,action);const {id:_,...publicBody}=value;body=publicBody;status=200}catch(error){if(!(error instanceof Error)||error.name!=='UserBotUpdateError')throw error;body={detail:error.message};status=400}const persisted=(await pool.query('SELECT group_attention_config_version FROM user_bots WHERE id=$1',[otherBot.id])).rows[0],epoch=(await pool.query("SELECT min(context_epoch)::int AS n FROM conversation_sessions WHERE user_id=$1 AND source<>'web'",[other])).rows[0].n;actual.push({status,body,version:persisted.group_attention_config_version,epoch})}
  assert.deepEqual(actual.map(step=>step.status),[200,200,200,200,200,400,400,200,400,200,200,200,200,200])
  assert.doesNotMatch(JSON.stringify(actual),/replacement-secret|must-rollback|gcm1:/)
  for(const [index,step] of actual.entries()){
   if(step.status===400&&index>0){
    assert.equal(step.version,actual[index-1]!.version)
    assert.equal(step.epoch,actual[index-1]!.epoch)
   }
  }
  const id=bot.id as number,original=(await pool.query('SELECT app_secret FROM user_bots WHERE id=$1',[id])).rows[0].app_secret;let publications=0
  const update=createUserBotUpdater(runtime.db,{encrypt,decrypt,publishChanged:async who=>{assert.equal(who,owner);publications++}})
  await assert.rejects(()=>update(other,id,{name:'forbidden'}),/机器人不存在/)
  const response=await update(owner,id,{name:'',app_id:' new-app ',app_secret:'ori••••••et',group_response_mode:'reply_all',group_attention_mode:'active',group_allowed_tools:['web_search','similar_image_search'],private_message_format:'markdown',private_streaming_enabled:true})
  assert.equal(response.name,'');assert.equal(response.app_id,'new-app');assert.equal(response.group_response_mode,'reply_all');assert.equal(response.private_streaming_enabled,true);assert.deepEqual(response.group_allowed_tools,['web_search','http_get','similar_image_search']);assert.equal((await pool.query('SELECT app_secret FROM user_bots WHERE id=$1',[id])).rows[0].app_secret,original)
  for(const change of [{group_response_mode:'invalid'},{group_attention_mode:'shadow'},{group_allowed_tools:['read_file']},{group_allowed_tools:['retired_tool']},{group_message_format:'smart'},{private_message_format:'compat',private_streaming_enabled:true}]){await assert.rejects(()=>update(owner,id,{name:'must-rollback',...change}));assert.equal((await pool.query('SELECT name FROM user_bots WHERE id=$1',[id])).rows[0].name,'')};assert.equal(publications,1)
  const compat=await update(owner,id,{private_message_format:'compat'});assert.equal(compat.private_streaming_enabled,false);await assert.rejects(()=>update(owner,id,{private_streaming_enabled:true}),/QQ 私聊流式仅支持 Markdown 格式/)
  await update(owner,id,{group_response_mode:'record_only'});const all=await update(owner,id,{group_requires_at:false});assert.equal(all.group_response_mode,'reply_all');assert.equal(all.group_read_enabled,false)
  await Promise.all([update(owner,id,{group_attention_mode:'quiet'}),update(owner,id,{group_attention_mode:'quiet'})]);assert.equal((await pool.query('SELECT group_attention_config_version FROM user_bots WHERE id=$1',[id])).rows[0].group_attention_config_version,2)
  const changed=await update(owner,id,{app_secret:' replacement-secret '});assert.doesNotMatch(JSON.stringify(changed),/replacement-secret|gcm1:/);assert.equal(decrypt((await pool.query('SELECT app_secret FROM user_bots WHERE id=$1',[id])).rows[0].app_secret),'replacement-secret')
  await update(owner,id,{app_secret:'  '});assert.equal((await pool.query('SELECT app_secret FROM user_bots WHERE id=$1',[id])).rows[0].app_secret,'')
  const feishu=(await pool.query("INSERT INTO user_bots(user_id,platform,app_id,app_secret) VALUES($1,'feishu','synthetic-app','gcm1:broken') RETURNING id",[owner])).rows[0].id
  assert.equal((await update(owner,id,{name:'unrelated-corrupt-key-safe'})).name,'unrelated-corrupt-key-safe')
  await assert.rejects(()=>update(owner,feishu,{group_chat_enabled:true}),/仅适用于 QQ 或 Telegram/)
  assert.equal((await update(owner,feishu,{private_streaming_enabled:false})).private_streaming_enabled,false)
  assert.equal((await pool.query('SELECT private_streaming_enabled FROM user_bots WHERE id=$1',[feishu])).rows[0].private_streaming_enabled,false)
  assert.equal((await update(owner,feishu,{private_streaming_enabled:true})).private_streaming_enabled,true)
  assert.equal((await update(owner,feishu,{feishu_group_chat_enabled:true})).feishu_group_chat_enabled,true)
  await pool.query("UPDATE user_bots SET platform='telegram' WHERE id=$1",[feishu]);assert.equal((await update(owner,feishu,{group_chat_enabled:true})).group_chat_enabled,true);await assert.rejects(()=>update(owner,feishu,{feishu_group_chat_enabled:false}),/仅适用于飞书/)
  assert.equal((await update(owner,feishu,{private_streaming_enabled:false})).private_streaming_enabled,false)
  assert.equal((await pool.query('SELECT private_streaming_enabled FROM user_bots WHERE id=$1',[feishu])).rows[0].private_streaming_enabled,false)
  assert.equal((await update(owner,feishu,{private_streaming_enabled:true})).private_streaming_enabled,true)
  await pool.query("UPDATE user_bots SET platform='wechat' WHERE id=$1",[feishu]);await assert.rejects(()=>update(owner,feishu,{private_streaming_enabled:false}),/该平台不支持私聊流式传输/)
 }finally{await runtime.close();await pool.end();await admin.query(`DROP SCHEMA "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
})
