import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {createProviderCapabilityPreview} from '../../../../packages/core/src/byok/capabilities-preview.js'
import { registerProviderCapabilityPreviewRoute } from '../../src/modules/byok/routes.js'
import {installHttpErrorHandler} from '../../src/http/errors.js'

const samples=[
 {provider:'openai',model:'gpt-4.1'},
 {provider:'qwen',model:'qwen-max',api_format:'responses'},
 {provider:'minimax',model:'MiniMax-M3',api_format:'anthropic'},
 {provider:'ollama',model:'qwen3:8b',ollama_api_mode:'native'},
 {provider:'local',model:'synthetic-model',api_format:'responses',local_runtime:'vllm'},
 {provider:'custom',model:'synthetic-model',base_url:'https://gateway.example.invalid/v1'},
]

test('无凭据预览区分默认协议、用户选择和模型名称', async t=>{
 const expected=[
  ['openai','openai'],['openai','responses'],['anthropic','anthropic'],
  ['native','openai'],['openai','responses'],['openai','openai'],
 ]
 const preview=createProviderCapabilityPreview(()=>true)
 for (const [index, item] of samples.entries()) await t.test(item.provider,()=>{
  const result=preview(item)
  assert.equal(result.model,item.model)
  assert.deepEqual([result.default_api_format,result.selected_api_format],expected[index])
  assert.ok(result.supported_api_formats.includes(result.selected_api_format))
 })
})

test('能力预览HTTP认证/gate/DTO限制且不接受或回显额外凭据字段',async()=>{
 let enabled=true,calls=0
 const preview=createProviderCapabilityPreview(()=>enabled)
 const app=Fastify();installHttpErrorHandler(app)
 registerProviderCapabilityPreviewRoute(app,{requireUser:async(request,reply)=>{if(request.headers.authorization!=='user')return reply.code(401).send({detail:'未授权'})},preview:config=>{calls++;return preview(config)}})
 try{
  assert.equal((await app.inject({method:'POST',url:'/api/v1/byok/capabilities',payload:{provider:'qwen'}})).statusCode,401)
  assert.equal(calls,0)
  const response=await app.inject({method:'POST',url:'/api/v1/byok/capabilities',headers:{authorization:'user'},payload:{provider:'qwen',api_key:'synthetic-private-key',capability_overrides:{audio:true}}})
  assert.equal(response.statusCode,200);assert.equal(response.json().provider,'qwen');assert.equal(response.body.includes('synthetic-private-key'),false);assert.deepEqual(response.json().overrides,{})
  for(const payload of [{provider:''},{provider:'x'.repeat(65)},{provider:'qwen',model:3}])assert.equal((await app.inject({method:'POST',url:'/api/v1/byok/capabilities',headers:{authorization:'user'},payload})).statusCode,422)
  enabled=false
  const blocked=await app.inject({method:'POST',url:'/api/v1/byok/capabilities',headers:{authorization:'user'},payload:{provider:'qwen'}})
  assert.equal(blocked.statusCode,403)
 }finally{await app.close()}
})
