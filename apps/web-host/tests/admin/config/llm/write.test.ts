import assert from 'node:assert/strict'
import test from 'node:test'
import {join} from 'node:path'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {createLlmPresetMutations} from '../../../../../../packages/core/src/agent/config/llm-preset-mutations.js'
import {createLlmStrategyFileMutator} from '../../../../src/modules/admin/llm-strategy.js'

test('新建/更新完整配置完整写入，密钥保留、目标变更、联网策略、token约束及独立保存',async()=>{
 const base={ai:{provider:'openai',model:'old-model'},ai_presets:{active_id:'a',items:[{id:'a',name:'测试',max_tokens:25600,context_tokens:128000,provider:'qwen',api_key:'synthetic-old-key',base_url:'https://example.invalid/v1',model:'qwen-model',web_search_enabled:true,api_format:'responses',capability_overrides:{audio:true},capability_checked_at:'old-check',capability_fingerprint:'old-fingerprint'},{id:'b',provider:'minimax',model:'b-model',api_key:'synthetic-b'}]},other:{keep:true}}
 const cases=[{method:'create',body:{name:'新模型',provider:'qwen',api_format:'responses',api_key:'synthetic-new-key'}},{method:'create',body:{name:'本地',provider:'local',image_detail:'bad'}},{method:'create',body:{name:'不支持',provider:'openai',web_search_enabled:true}},{method:'create',body:{name:'窗口',provider:'openai',max_tokens:20,context_tokens:20}},{method:'update',id:'a',body:{name:'新名称',api_key:'',model:'new-model',base_url:'https://changed.example.invalid/v1'}},{method:'update',id:'a',body:{provider:'openai',api_key:'synthetic-replacement',image_detail:'bad'}},{method:'update',id:'a',body:{capability_overrides:{tools:false}}},{method:'update',id:'b',body:{in_pool:true,audio:true}},{method:'update',id:'a',body:{api_key:null,model:null}},{method:'update',id:'a',body:{provider:'local',web_search_enabled:true}},{method:'update',id:'a',body:{max_tokens:128000}},{method:'update',id:'missing',body:{max_tokens:128000}}]
 await Promise.all(cases.map(async(item,index)=>{
  let document:Record<string,unknown>=structuredClone(base),invalidated=0
  const operations=createLlmPresetMutations(async work=>{const next=structuredClone(document),out=work(next);document=next;return out},async()=>{invalidated++;return 0},()=> 'p_12345678')
  let status=200,response:unknown
  try{response=item.method==='create'?await operations.create(item.body as Parameters<typeof operations.create>[0]):await operations.update(item.id!,item.body as Parameters<typeof operations.create>[0])}catch(error){const e=error as Error&{status:number};status=e.status;response={detail:e.message}}
  assert.equal(status,[200,200,422,422,200,200,200,200,200,422,422,404][index],`case ${index}`)
  assert.doesNotMatch(JSON.stringify(response),/synthetic-new-key|synthetic-replacement|synthetic-old-key/)
  const saved = (document.ai_presets as typeof base.ai_presets).items
  if(index===0)assert.equal(saved.find(p=>p.id==='p_12345678')?.api_key,'synthetic-new-key')
  if(index===4){
   assert.equal(saved[0]?.model,'new-model')
   assert.deepEqual(document.ai,base.ai)
  }
  if(index===5)assert.equal(saved[0]?.api_key,'synthetic-replacement')
  if(status===200){assert.equal(invalidated,1)}else{assert.deepEqual(document,base);assert.equal(invalidated,0)}
 }))
})
test('持锁并发新建不丢预设，状态失效失败保留已提交配置，保存失败不失效',async()=>{
 const root=await mkdtemp(join(tmpdir(),'gugu-llm-mutations-')),path=join(root,'config.json')
 try{
  await writeFile(path,JSON.stringify({ai_presets:{active_id:'',items:[]},other:{keep:true}}));let id=0,invalidated=0
  const operations=createLlmPresetMutations(createLlmStrategyFileMutator(path),async()=>{invalidated++;return 0},()=>`p_${++id}`)
  await Promise.all([operations.create({name:'甲',provider:'local'}),operations.create({name:'乙',provider:'qwen',api_format:'responses'})])
  const stored=JSON.parse(await readFile(path,'utf8'));assert.equal(stored.ai_presets.items.length,2);assert.equal(stored.ai_presets.active_id,undefined);assert.equal(stored.ai_presets.items[0].model,'');assert.equal(stored.ai_presets.items[0].context_tokens,256000);assert.equal(stored.ai_presets.items[0].max_tokens,51200);assert.equal(invalidated,2);assert.deepEqual(stored.other,{keep:true})
  const failed=createLlmPresetMutations(createLlmStrategyFileMutator(path),async()=>{throw new Error('synthetic state failure')},()=> 'p_failed')
  await assert.rejects(()=>failed.update(stored.ai_presets.items[0].id,{model:'saved-model',api_key:''}),/synthetic state failure/);assert.equal(JSON.parse(await readFile(path,'utf8')).ai_presets.items[0].model,'saved-model')
  await writeFile(path,'{');await assert.rejects(()=>operations.create({name:'丙',provider:'local'}),/模型配置/);assert.equal(invalidated,2);assert.equal(await readFile(path,'utf8'),'{')
 }finally{await rm(root,{recursive:true,force:true})}
})
