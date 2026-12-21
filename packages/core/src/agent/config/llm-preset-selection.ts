import { DEFAULT_LLM_CONTEXT_TOKENS, DEFAULT_LLM_OUTPUT_TOKENS } from '../../contracts/index.js'
import {ensureLlmPresets,LlmStrategyConfigurationError,type LlmStrategyMutator} from './llm-strategy.js'
type Document=Record<string,unknown>
export class LlmPresetSelectionError extends Error {
 override name='LlmPresetSelectionError'
 constructor(readonly code:'not_found',message:string){super(message)}
}
import { llmPresetKeys as keys } from './llm-strategy.js'
const defaults:Document={max_tokens:DEFAULT_LLM_OUTPUT_TOKENS,context_tokens:DEFAULT_LLM_CONTEXT_TOKENS,thinking:'',reasoning_effort:'',reasoning_persistence:'off',image:false,image_detail:'auto',video:false,audio:false,web_search_enabled:false,api_format:'',ollama_mode:'local',ollama_api_mode:'native',ollama_keep_alive:'5m',deployment_mode:'cloud',local_runtime:'other',capability_overrides:{},capability_checked_at:'',capability_fingerprint:''}
export function llmAiSegment(item:Document):Document{
 return Object.fromEntries(keys.map(key=>[key,Object.hasOwn(item,key)?item[key]:Object.hasOwn(defaults,key)?structuredClone(defaults[key]):null]))
}
function itemId(value:unknown):unknown{
 if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,'id'))throw new LlmStrategyConfigurationError()
 return (value as Document).id
}
/** 删除预设后使旧推理状态失效。 */
export function createLlmPresetSelection(mutate:LlmStrategyMutator,invalidate:()=>Promise<number>){
 const commit=async<T>(work:(document:Document,presets:Document)=>T):Promise<T>=>{
  let result:T
  try{result=await mutate(document=>work(document,ensureLlmPresets(document)))}catch(error){if(error instanceof LlmPresetSelectionError)throw error;throw new LlmStrategyConfigurationError()}
  await invalidate();return result
 }
 return {
  delete(id:string){return commit((_document,presets)=>{
   const items=Object.hasOwn(presets,'items')?presets.items:[]
   if(!Array.isArray(items))throw new LlmStrategyConfigurationError()
   if(!items.some(value=>itemId(value)===id))throw new LlmPresetSelectionError('not_found','预设不存在')
   presets.items=items.filter(value=>itemId(value)!==id)
   return {deleted:id}
  })},
 }
}
