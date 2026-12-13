import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {registerLlmPresetMutationRoutes} from '../../../../src/modules/admin/llm-settings.js'
import {createLlmPresetMutations} from '../../../../../../packages/core/src/agent/config/llm-preset-mutations.js'
import {installHttpErrorHandler} from '../../../../src/http/errors.js'

test('LLM创建/更新DTO字段校验，权限先于写入，响应遮蔽凭据',async()=>{
 const cases=[{method:'POST',body:{}},{method:'POST',body:{name:'甲',provider:'local',max_tokens:25600,context_tokens:128000}},{method:'POST',body:{name:'甲',provider:1}},{method:'POST',body:{name:'甲',provider:'local',max_tokens:true,context_tokens:'2.0',image:'yes',capability_overrides:{tools:'false'}}},{method:'POST',body:{name:'甲',provider:'local',max_tokens:'1_000',context_tokens:2000}},{method:'POST',body:{name:'甲',provider:'local',max_tokens:1.2}},{method:'POST',body:{name:'甲',provider:'local',context_tokens:1}},{method:'POST',body:{name:'甲',provider:'local',api_key:null}},{method:'POST',body:{name:'甲',provider:'local',reasoning_persistence:'bad'}},{method:'PUT',body:{name:null,model:null,api_key:''}},{method:'PUT',body:{max_tokens:'2.0',context_tokens:1000,image:1,in_pool:'on',capability_overrides:{tools:0}}},{method:'PUT',body:{max_tokens:null,context_tokens:null}},{method:'PUT',body:{capability_overrides:[]}},{method:'PUT',body:{model:2}},{method:'PUT',body:{image:[]}}, {method:'PUT',body:[]},{method:'PUT',body:null}]
 const app=Fastify();installHttpErrorHandler(app);let calls=0
 const operations=createLlmPresetMutations(async work=>{calls++;return work({ai_presets:{active_id:'a',items:[{id:'a',name:'原名称',provider:'qwen',api_key:'synthetic-old-secret',model:'original',api_format:'responses'}]}})},async()=>0,()=> 'p_12345678')
 registerLlmPresetMutationRoutes(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')return reply.code(req.headers.authorization?403:401).send({detail:'拒绝访问'})},operations})
 try{
  const base='/api/v1/admin/agent/llm-presets'
  for(const method of ['POST','PUT'] as const){const url=method==='POST'?base:`${base}/a`;assert.equal((await app.inject({method,url,payload:{}})).statusCode,401);assert.equal((await app.inject({method,url,payload:{},headers:{authorization:'user'}})).statusCode,403)}assert.equal(calls,0)
  for(const [index,item] of cases.entries()){
   const response=await app.inject({method:item.method as 'POST'|'PUT',url:item.method==='POST'?base:`${base}/a`,headers:{authorization:'admin','content-type':'application/json'},payload:JSON.stringify(item.body)})
   assert.equal(response.statusCode,[422,200,422,200,200,422,422,422,422,200,200,200,422,422,422,422,422][index],`case ${index}`)
   if(index===4)assert.equal(response.json().max_tokens,1000)
   if(index===10)assert.deepEqual(response.json().capability_overrides,{tools:false})
   assert.doesNotMatch(response.body,/synthetic-old-secret/)
  }
 }finally{await app.close()}
})
