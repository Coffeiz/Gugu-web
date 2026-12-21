import {sql,type Kysely} from 'kysely'

type Document=Record<string,unknown>
export type LlmStrategyMutator=<T>(work:(document:Document)=>T)=>Promise<T>
export class LlmStrategyConfigurationError extends Error {override name='LlmStrategyConfigurationError';constructor(message='暂时无法保存模型配置'){super(message)}}
const record=(value:unknown):value is Document=>!!value&&typeof value==='object'&&!Array.isArray(value)
export const llmPresetKeys=['provider','api_key','base_url','model','max_tokens','context_tokens','thinking','reasoning_effort','reasoning_persistence','image','video','image_detail','audio','web_search_enabled','api_format','ollama_mode','ollama_api_mode','ollama_keep_alive','deployment_mode','local_runtime','capability_overrides','capability_checked_at','capability_fingerprint'] as const
export function ensureLlmPresets(document:Document):Document{
 if(Object.hasOwn(document,'ai_presets')){
  if(!record(document.ai_presets))throw new LlmStrategyConfigurationError()
  // 旧版激活项只决定初始顺序，后续配置写入不再维护全局选择。
  const presets=document.ai_presets
  if(typeof presets.active_id==='string'&&Array.isArray(presets.items)){
   const index=presets.items.findIndex(item=>record(item)&&item.id===presets.active_id)
   if(index>0)presets.items.unshift(...presets.items.splice(index,1))
  }
  delete presets.active_id
  return presets
 }
 const ai=document.ai===undefined?{}:document.ai
 if(!record(ai))throw new LlmStrategyConfigurationError()
 const provider=Object.hasOwn(ai,'provider')?ai.provider:'openai'
 const get=(field:string,fallback:unknown)=>Object.hasOwn(ai,field)?ai[field]:fallback
 const item={id:'default',name:provider===null?'None':provider===true?'True':provider===false?'False':String(provider),provider,
  api_key:get('api_key',''),base_url:get('base_url',''),model:get('model',''),thinking:get('thinking','disabled'),reasoning_persistence:get('reasoning_persistence','off'),ollama_mode:get('ollama_mode','local')}
 const fields=Object.fromEntries(llmPresetKeys.filter(key=>Object.hasOwn(ai,key)).map(key=>[key,ai[key]]))
 const value={items:[{...fields,...item}]};document.ai_presets=value;return value
}
/** 全局配置变化只清 active continuation；不解密、不删除会话或 canonical history。 */
export async function invalidateAllProviderReasoningStates<DB>(db:Kysely<DB>):Promise<number>{
 const result=await sql<{id:number}>`UPDATE provider_reasoning_states SET status='invalidated',invalidated_reason='config_changed',invalidated_at=CURRENT_TIMESTAMP,encrypted_payload='',payload_nonce='',encrypted_data_key='',payload_size=0,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE status='active' RETURNING id`.execute(db)
 return result.rows.length
}
