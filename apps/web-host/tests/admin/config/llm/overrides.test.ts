import { bindModelSecrets } from '../../../../src/adapters/config/model-secrets.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {createLlmCapabilityOverrideSetter} from '../../../../../../packages/core/src/agent/config/llm-capability-overrides.js'
import {createLlmStrategyFileMutator} from '../../../../src/modules/admin/llm-strategy.js'

test('人工能力覆盖校验白名单、替换、清指纹、保留独立配置及错误顺序',async()=>{
 const base={ai:{provider:'openai',model:'old-model',api_key:'synthetic-old'},ai_presets:{active_id:'a',items:[{id:'a',provider:'openai',model:'a-model',api_key:'synthetic-a',capability_overrides:{audio:true},capability_checked_at:'old-check',capability_fingerprint:'old-fingerprint'},{id:'b',provider:'openai',model:'b-model',api_key:'synthetic-b',capability_checked_at:'other-check',capability_fingerprint:'other-fingerprint'}]},other:{keep:true}}
 const cases=[{id:'a',body:{tools:false,image:true}},{id:'b',body:{thinking:true,structured_json:false}},{id:'a',body:{}},{id:'missing',body:{tools:true}},{id:'missing',body:{unknown:true}},{id:'a',body:{tools:1}}]
 for(const [index,item] of cases.entries()){
  let document:Record<string,unknown>=structuredClone(base),invalidated=0
  const set=createLlmCapabilityOverrideSetter(async work=>{const next=structuredClone(document),response=work(next);document=next;return response},async()=>{invalidated++;return 0})
  let status=200,response:unknown
  try{response=await set(item.id,item.body)}catch(error){const e=error as Error&{code:string};status=e.code==='not_found'?404:400;response={detail:e.message}}
  assert.equal(status,[200,200,200,404,400,400][index],`case ${index}`)
  if(status===200){
   assert.deepEqual(response,{capability_overrides:item.body})
   const selected=(document.ai_presets as typeof base.ai_presets).items.find(entry=>entry.id===item.id)
   assert.deepEqual(selected?.capability_overrides,item.body)
   if(item.id==='a'){
    assert.equal(selected?.capability_checked_at,'')
    assert.equal(selected?.capability_fingerprint,'')
    assert.deepEqual(document.ai,base.ai)
   }
  }
  if(status===200){assert.equal(invalidated,1)}else{assert.deepEqual(document,base);assert.equal(invalidated,0)}
 }
})
test('持久化预设能力覆盖，失效失败时文件仍已提交',async t=>{
 const root=await mkdtemp(join(tmpdir(),'gugu-capability-override-')),path=join(root,'config.json')
  t.after(bindModelSecrets(path, { CREDENTIALS_MASTER_KEY: 'synthetic-test-key' }))
 try{
  await writeFile(path,JSON.stringify({ai:{obsolete_field:'old',capability_overrides:{audio:true}},ai_presets:{active_id:'a',items:[{id:'a',provider:'openai',base_url:'https://example.invalid/v1',api_key:'synthetic-key',model:'synthetic-model',api_format:'openai',capability_checked_at:'old',capability_fingerprint:'old'}]},other:{keep:true}}))
  const set=createLlmCapabilityOverrideSetter(createLlmStrategyFileMutator(path),async()=>{throw new Error('synthetic state failure')})
  await assert.rejects(()=>set('a',{tools:false,parallel_tools:false,image:true}),/synthetic state failure/)
  const snapshot=JSON.parse(await readFile(path,'utf8')).ai_presets.items[0].capability_overrides
  assert.deepEqual(snapshot,{tools:false,parallel_tools:false,image:true})
  const document=JSON.parse(await readFile(path,'utf8'));assert.equal(document.ai_presets.items[0].capability_checked_at,'');assert.equal(document.ai_presets.items[0].capability_fingerprint,'');assert.deepEqual(document.other,{keep:true});assert.equal(Object.hasOwn(document.ai,'obsolete_field'),true)
 }finally{await rm(root,{recursive:true,force:true})}
})
