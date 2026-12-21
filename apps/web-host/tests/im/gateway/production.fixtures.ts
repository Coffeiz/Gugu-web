import { checkpointReadSql, createPostgresCheckpointCodec, type StoredCheckpoint } from '../../../src/modules/agent/run/checkpoint.js'
import { agentPromptDefaults } from '@gugu/core/agent/context/prompts'
import { migratePostgres } from '@gugu/database/postgres'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createPostgresRuntime} from '@gugu/core/data'
import {encryptEncryptedString} from '../../../src/adapters/security/encrypted-string.js'

/** 在隔离数据库的随机 schema 上运行正式迁移，配置和数据均为合成样本。 */
export async function createImProductionFixture(options:{databaseUrl?:string;platform?:'telegram'|'qq'|'feishu'|'wechat'}){
 const databaseUrl=options.databaseUrl??process.env.GUGU_IM_GATEWAY_TEST_DATABASE_URL
 if(!databaseUrl)throw Error('生产fixture需要显式隔离PG')
 const {Pool}=await import('pg'),root=await mkdtemp(join(tmpdir(),'gugu-im-production-')),schema=`im_production_${randomUUID().replaceAll('-','')}`
 const admin=new Pool({connectionString:databaseUrl}),pool=new Pool({connectionString:databaseUrl,options:`-c search_path=${schema}`,max:8}),deliveryPool=new Pool({connectionString:databaseUrl,options:`-c search_path=${schema}`,max:4})
 const storageRoot=join(root,'storage'),promptRoot=join(root,'prompts'),configPath=join(root,'config.fixture.json'),ownerId=randomUUID(),otherOwnerId=randomUUID(),secretKey=randomUUID()
 let core:Awaited<ReturnType<typeof createPostgresRuntime>>|undefined,closed=false
 const close=async()=>{if(closed)return;closed=true;await core?.close();await pool.end();await deliveryPool.end();await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await admin.end();await rm(root,{recursive:true,force:true})}
 try{
  await Promise.all([mkdir(storageRoot,{recursive:true}),mkdir(promptRoot,{recursive:true})])
  for(const name of ['default.md','persona.md','skills.md','policy.md'])await writeFile(join(promptRoot,name),`# 合成测试规范\n你是合成测试助手。仅处理当前授权用户与当前会话的任务。\n`)
  await mkdir(join(promptRoot,'im'),{recursive:true})
  const packagedPrompts=agentPromptDefaults
  for(const name of ['compress_conv.md','im/group_chat.md','im/group_compress.md','memory_compress.md','profile_compact.md','pattern_compact.md'])await writeFile(join(promptRoot,name),await readFile(join(packagedPrompts,name)))
  await admin.query(`CREATE SCHEMA "${schema}"`)
  await migratePostgres(pool, 'apply')
  const { rows } = await pool.query<{ table_name: string; column_name: string; data_type: string }>(
   'SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = current_schema()',
  )
  const metadata = new Map<string, Map<string, string>>()
  for (const { table_name, column_name, data_type } of rows) {
   const columns = metadata.get(table_name) ?? new Map<string, string>()
   columns.set(column_name, data_type)
   metadata.set(table_name, columns)
  }
  core=await createPostgresRuntime({url:databaseUrl,schema,maxConnections:6})
  async function insert(table:string,overrides:Record<string,unknown>){
   const meta=metadata.get(table)
   if(!meta||!/^[a-z_]+$/u.test(table)||Object.keys(overrides).some(k=>!meta.has(k)))throw Error('合成fixture表或字段无效')
   const values=overrides,keys=Object.keys(values)
   return (await pool.query(`INSERT INTO "${table}"(${keys.map(k=>`"${k}"`).join(',')}) VALUES(${keys.map((_,i)=>`$${i+1}`).join(',')}) RETURNING *`,keys.map(k=>['json','jsonb'].includes(meta.get(k)!)?JSON.stringify(values[k]):values[k]))).rows[0]!
  }
  await insert('users',{id:ownerId,username:'moon_synthetic',email:'moon_synthetic@example.test',hashed_password:'synthetic-password-hash',is_active:true,account_status:'active',timezone:'UTC'})
  await insert('users',{id:otherOwnerId,username:'other_synthetic',email:'other_synthetic@example.test',hashed_password:'synthetic-password-hash',is_active:true,account_status:'active',timezone:'UTC'})
  const platform=options.platform??'telegram'
  const bot=await insert('user_bots',{user_id:ownerId,platform,name:'合成咕咕',app_id:platform==='feishu'?'cli_synthetic':'synthetic-app',app_secret:encryptEncryptedString(secretKey,platform==='telegram'?'123456789:synthetic_token_for_gateway_fixture':'synthetic-platform-token'),enabled:true,owner_platform_user_id:platform==='telegram'?'202':'synthetic-owner',group_chat_enabled:true,group_requires_at:false,group_attention_mode:'autonomous'})
  const document={agent:{memory_enabled:true},im:{telegram:true,qq:true,feishu:true,wechat:true},ai:{provider:'openai',model:'synthetic-model',api_key:'synthetic-provider-key',base_url:'https://provider.example.test/v1',api_format:'openai',context_window:32000},byok:{enabled:false}}
  await writeFile(configPath,JSON.stringify(document))
  const environment:NodeJS.ProcessEnv={SECRET_KEY:secretKey,LOCAL_DEPLOYMENT:'true',BYOK__ENABLED:'false',AI:JSON.stringify(document.ai),QUOTA__DEFAULT_TOKEN_LIMIT_6H:''}
  // 按正式查询同时取回头与独立上下文，测试必须检查完整的持久化内容。
  const snapshots = createPostgresCheckpointCodec(secretKey)
  async function readCheckpoint<C = unknown>(row: { user_id: string; session_id: number | string; run_id: string }) {
   const identity = { ownerId: row.user_id, sessionId: String(row.session_id), runId: row.run_id }
   const { rows: [stored] } = await pool.query<StoredCheckpoint>(checkpointReadSql, [row.user_id, row.session_id, row.run_id])
   if (!stored) throw new Error('缺少测试运行快照')
   return snapshots.decode<C>(identity, stored)
  }
  return {readCheckpoint,pool,deliveryPool,core,root,schema,storageRoot,promptRoot,configPath,configOverridePath:configPath,environment,ownerId,otherOwnerId,botId:String(bot.id),secretKey,platform,insert,close}
 }catch(error){await close();throw error}
}
