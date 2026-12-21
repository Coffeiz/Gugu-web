import assert from 'node:assert/strict'
import test from 'node:test'
import {createLlmModelDirectory} from '../../../../../../packages/core/src/agent/config/llm-model-directory.js'
import type {ProviderTransport,ProviderHttpRequest} from '../../../../../../packages/core/src/agent/providers/contracts.js'

test('模型目录验证协议、去重排序、异常状态且不回显上游密钥',async()=>{
 const cases=[{provider:'openai',payload:{data:[{id:'z'},{id:'a'},{id:'a'},{id:''},{id:0},{id:null},{name:'no'},{id:'\uE000'},{id:'😀'}]}},{provider:'anthropic',payload:[{id:'claude'}]},{provider:'ollama',api_key:'含中文',payload:{models:[{name:'native-model'}]}},{provider:'qwen',api_format:'dashscope',base_url:'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation',payload:{data:[{id:'qwen'}]}},{provider:'qwen',api_format:'dashscope',base_url:'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation///',payload:{data:[{id:'qwen-trailing'}]}},{provider:'local',base_url:'http://127.0.0.1:42424/v1',payload:{data:[{id:'local'}]}},{provider:'mimo',payload:{data:[]}},{provider:'openai',status:401,payload:{error:'synthetic-upstream-secret'}},{provider:'openai',status:429,payload:{error:'synthetic-upstream-secret'}},{provider:'openai',status:500,payload:{error:'synthetic-upstream-secret'}},{provider:'openai',payload:{data:null}},{provider:'openai',payload:{data:{ignored:true}}},{provider:'openai',payload:{data:[{id:true},{id:3},{id:['nested',true,null]},{id:{alias:'m'}},{id:[]},{id:{}}]}},{provider:'openai',raw:'{"data":[{"id":1.0},{"id":1e-7},{"id":1000000000000000000000},{"id":0.0}]}'},{provider:'openai',raw:'bad-json'}].map(item=>({api_key:'synthetic-key',api_format:'',base_url:'',status:200,...item}))
 for(const [index,item] of cases.entries()){
  const requests:unknown[]=[];let cancelled=0,closed=0
  const transport:ProviderTransport={request:async(request:ProviderHttpRequest)=>{requests.push({url:request.url,headers:Object.fromEntries(Object.entries(request.headers).map(([key,value])=>[key.toLowerCase(),value]))});return {status:item.status,headers:{},body:(async function*(){yield Buffer.from(item.raw??JSON.stringify(item.payload))})(),cancel(){cancelled++}}},close:async()=>{closed++}}
  const read=createLlmModelDirectory(()=>transport)
  let status=200,body:unknown
  try{body=await read(item)}catch(error){const e=error as Error&{status:number};status=e.status;body={detail:e.message}}
  const models=[
   ['a','z','\uE000','😀'],['claude'],[],['qwen'],['qwen-trailing'],['local'],[],
   null,null,null,null,[],['3','True',"['nested', True, None]","{'alias': 'm'}"],['1.0','1000000000000000000000','1e-07'],null,
  ][index]
  assert.equal(status,models===null?502:200,`case ${index}`)
  if(models===null)assert.match((body as {detail:string}).detail,/鉴权失败|暂不支持模型列表|获取模型列表失败/)
  else assert.deepEqual(body,{models,source:'provider'})
  const endpoint=[
   'https://api.openai.com/v1/models','https://api.anthropic.com/v1/models','http://127.0.0.1:11434/api/tags',
   'https://dashscope.aliyuncs.com/compatible-mode/v1/models','https://dashscope.aliyuncs.com/compatible-mode/v1/models',
   'http://127.0.0.1:42424/v1/models','https://api.xiaomimimo.com/v1/models',
  ][index]??'https://api.openai.com/v1/models'
  assert.equal(requests.length,1)
  assert.equal((requests[0] as {url:string}).url,endpoint)
  assert.equal(cancelled,1);assert.equal(closed,1);assert.doesNotMatch(JSON.stringify(body),/synthetic-upstream-secret/)
 }
})
