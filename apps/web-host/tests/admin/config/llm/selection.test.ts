import assert from 'node:assert/strict'
import test from 'node:test'
import {createLlmPresetSelection} from '../../../../../../packages/core/src/agent/config/llm-preset-selection.js'

test('激活完整同步模型字段；保留激活及删除非当前预设的历史行为',async()=>{
 const document={ai:{provider:'old',api_key:'synthetic-old',model:'old-model',unrelated:'discard-on-activate'},ai_presets:{active_id:'a',strategy:'pool',pool_mode:'round_robin',items:[{id:'a',name:'A',provider:'openai',model:'a-model',api_key:'synthetic-a'},{id:'b',name:'B',provider:'ollama',model:'b-model',max_tokens:25600,context_tokens:128000,api_key:'synthetic-b',base_url:'https://example.invalid',api_format:'openai',thinking:'enabled',image:true,video:true,audio:true,web_search_enabled:true,ollama_mode:'cloud',capability_overrides:{tools:false},custom:'preserved'}],custom:'keep'},storage:{backend:'local'},other:{preserve:true}}
 const cases=[{document,operation:'activate',id:'b'},{document,operation:'activate',id:'missing'},{document,operation:'delete',id:'b'},{document,operation:'delete',id:'a'},{document:{ai:{model:'legacy'}},operation:'activate',id:'default'}]
 for(const [index,item] of cases.entries()){
  let current:Record<string,unknown>=structuredClone(item.document),invalidations=0,writes=0
  const operations=createLlmPresetSelection(async work=>{const next=structuredClone(current),result=work(next);current=next;writes++;return result},async()=>{invalidations++;return 0})
  let response:unknown,status=200
  try{response=await (item.operation==='activate'?operations.activate(item.id):operations.delete(item.id))}
  catch(error){const e=error as Error&{code:string};status=e.code==='not_found'?404:400;response={detail:e.message}}
  assert.equal(status,[200,404,200,400,200][index],`case ${index}`)
  const settings=current as typeof document & {ai:{context_tokens:number;max_tokens:number}}
  if(status===200){
   assert.deepEqual(response,item.operation==='activate'?{active_id:item.id}:{deleted:item.id})
   if(item.id==='default'){
    assert.equal(settings.ai.context_tokens,256000)
    assert.equal(settings.ai.max_tokens,51200)
   }else{
    assert.deepEqual(settings.other,{preserve:true})
    assert.deepEqual(settings.storage,{backend:'local'})
    if(item.operation==='activate'){
     assert.equal(settings.ai.model,'b-model')
     assert.equal(settings.ai.api_key,'synthetic-b')
     assert.equal(settings.ai_presets.active_id,'b')
    }else assert.deepEqual(settings.ai_presets.items.map(p=>p.id),['a'])
   }
  }
  if(status===200){assert.equal(invalidations,1);assert.equal(writes,1)}
  else{assert.deepEqual(current,item.document);assert.equal(invalidations,0);assert.equal(writes,0)}
 }
})
test('状态失效失败时配置已提交，保存失败不调用状态清理',async()=>{
 let current:Record<string,unknown>={ai_presets:{active_id:'a',items:[{id:'a',model:'a'},{id:'b',model:'b'}]}},invalidations=0
 const operations=createLlmPresetSelection(async work=>work(current),async()=>{invalidations++;throw new Error('synthetic DB failure')})
 await assert.rejects(()=>operations.activate('b'),/synthetic DB failure/)
 assert.equal((current.ai_presets as Record<string,unknown>).active_id,'b');assert.equal(invalidations,1)
 await assert.rejects(()=>operations.delete('a'),/synthetic DB failure/)
 assert.deepEqual((current.ai_presets as Record<string,unknown>).items,[{id:'b',model:'b'}]);assert.equal(invalidations,2)
 const failed=createLlmPresetSelection(async()=>{throw new Error('synthetic save failure')},async()=>{invalidations++;return 0})
 await assert.rejects(()=>failed.activate('b'));assert.equal(invalidations,2)
})
