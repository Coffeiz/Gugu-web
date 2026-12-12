import {sql,type Kysely} from 'kysely'

type Document=Record<string,unknown>
export type LlmStrategyMutator=<T>(work:(document:Document)=>T)=>Promise<T>
export class LlmStrategyConfigurationError extends Error {override name='LlmStrategyConfigurationError';constructor(message='暂时无法保存模型配置'){super(message)}}
const record=(value:unknown):value is Document=>!!value&&typeof value==='object'&&!Array.isArray(value)
export function ensureLlmPresets(document:Document):Document{
 if(Object.hasOwn(document,'ai_presets')){
  if(!record(document.ai_presets))throw new LlmStrategyConfigurationError()
  return document.ai_presets
 }
 const ai=document.ai===undefined?{}:document.ai
 if(!record(ai))throw new LlmStrategyConfigurationError()
 const provider=Object.hasOwn(ai,'provider')?ai.provider:'openai'
 const get=(field:string,fallback:unknown)=>Object.hasOwn(ai,field)?ai[field]:fallback
 const item={id:'default',name:provider===null?'None':provider===true?'True':provider===false?'False':String(provider),provider,
  api_key:get('api_key',''),base_url:get('base_url',''),model:get('model',''),thinking:get('thinking','disabled'),reasoning_persistence:get('reasoning_persistence','off'),ollama_mode:get('ollama_mode','local')}
 const value={active_id:'default',items:[item]};document.ai_presets=value;return value
}
/** 全局配置变化只清 active continuation；不解密、不删除会话或 canonical history。 */
export async function invalidateAllProviderReasoningStates<DB>(db:Kysely<DB>):Promise<number>{
 const result=await sql<{id:number}>`UPDATE provider_reasoning_states SET status='invalidated',invalidated_reason='config_changed',invalidated_at=CURRENT_TIMESTAMP,encrypted_payload='',payload_nonce='',encrypted_data_key='',payload_size=0,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE status='active' RETURNING id`.execute(db)
 return result.rows.length
}
