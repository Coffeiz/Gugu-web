import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {registerLlmCapabilityOverrideRoute} from '../../../../src/modules/admin/llm-probe.js'
import {createLlmCapabilityOverrideSetter} from '../../../../../../packages/core/src/agent/config/llm-capability-overrides.js'
import {LlmStrategyConfigurationError} from '../../../../../../packages/core/src/agent/config/llm-strategy.js'
import {installHttpErrorHandler} from '../../../../src/http/errors.js'

test('能力覆盖请求的字典转换和错误优先级一致，权限先于副作用',async()=>{
 const payloads=[{},null,[],{tools:true},{tools:1,image:'YES',audio:0,video:'off'},{tools:1.0},{tools:2},{tools:null},{tools:[]},{tools:' true '},{unknown:true},{unknown:'bad'},{tools:'FALSE',parallel_tools:'on'}]
 const app=Fastify();installHttpErrorHandler(app);let calls=0,unavailable=false,stateFailure=false
 const set=createLlmCapabilityOverrideSetter(async work=>{calls++;if(unavailable)throw new LlmStrategyConfigurationError();return work({ai_presets:{active_id:'a',items:[{id:'a',provider:'openai'}]}})},async()=>{if(stateFailure)throw new Error('synthetic-secret-state');return 0})
 registerLlmCapabilityOverrideRoute(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')return reply.code(req.headers.authorization?403:401).send({detail:'拒绝访问'})},set})
 try{
  const url='/api/v1/admin/agent/llm-presets/a/capability-overrides',headers={authorization:'admin'}
  assert.equal((await app.inject({method:'PUT',url,payload:{}})).statusCode,401);assert.equal((await app.inject({method:'PUT',url,payload:{},headers:{authorization:'user'}})).statusCode,403);assert.equal(calls,0)
  for(const [index,payload] of payloads.entries()){
   const response=await app.inject({method:'PUT',url,payload:JSON.stringify(payload),headers:{...headers,'content-type':'application/json'}})
   assert.equal(response.statusCode,[200,422,422,200,200,200,422,422,422,422,400,422,200][index],`case ${index}`)
   if(index===4)assert.deepEqual(response.json().capability_overrides,{tools:true,image:true,audio:false,video:false})
   if(index===12)assert.deepEqual(response.json().capability_overrides,{tools:false,parallel_tools:true})
  }
  assert.equal((await app.inject({method:'PUT',url,headers})).statusCode,422)
  assert.equal((await app.inject({method:'PUT',url:url.replace('/a/','/missing/'),payload:{},headers})).statusCode,404)
  unavailable=true;assert.equal((await app.inject({method:'PUT',url,payload:{},headers})).statusCode,503)
  unavailable=false;stateFailure=true;const failed=await app.inject({method:'PUT',url,payload:{},headers});assert.equal(failed.statusCode,500);assert.doesNotMatch(failed.body,/synthetic-secret-state/)
 }finally{await app.close()}
})
