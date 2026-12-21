import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {createPerceptionEventExporter} from '@gugu/core/perception-export'
import {registerAdminPerceptionExportRoute} from '../../../../src/modules/admin/perception.js'
import {installHttpErrorHandler} from '../../../../src/http/errors.js'
const now=10000
test('导出全部遥测列表，时间窗含边界、缺时间默认0和稳定排序，无效记录不伪造结果',async()=>{
 const datasets=[['{',JSON.stringify({ts:10001,kind:'future'}),JSON.stringify({ts:6400,kind:'boundary'}),JSON.stringify({ts:6399.999999,kind:'outside'}),JSON.stringify({kind:'missing'}),JSON.stringify({ts:null,kind:'null'}),JSON.stringify({ts:0,kind:'zero'}),JSON.stringify({ts:10001,kind:'same-time'})],[],['null'],[JSON.stringify({ts:'synthetic'}),JSON.stringify({ts:1})],[JSON.stringify({ts:'𐀀'}),JSON.stringify({ts:'\uE000'})]]
 for(const [i,raw] of datasets.entries()){
  const read=createPerceptionEventExporter(async(key,start,stop)=>{assert.deepEqual([key,start,stop],['perc:events',0,-1]);return raw},()=>now)
  if(i===0){
   assert.deepEqual(await read(1n),{events:[raw[2],raw[1],raw[7]].map(s=>JSON.parse(s!)),filename:'perception_events_1h.json'})
   const all=await read()
   assert.equal(all.filename,'perception_events_allh.json')
   assert.deepEqual(all.events.map(e=>(e as {kind:string}).kind),['missing','null','zero','outside','boundary','future','same-time'])
   assert.equal((await read(2n)).events.length,4)
   assert.deepEqual((await read(-1n)).events,[])
   assert.deepEqual((await read(999999999999999999999999n)).events,all.events)
   await assert.rejects(()=>read(BigInt('9'.repeat(400))),RangeError)
  }else if(i===1)assert.deepEqual((await read()).events,[])
  else if(i===4){
   assert.deepEqual((await read()).events,[{ts:'\uE000'},{ts:'𐀀'}])
   await assert.rejects(()=>read(1n),TypeError)
  }else await assert.rejects(()=>read(),TypeError)
 }
})
test('导出管理员鉴权、JSON附件头与查询校验，无Redis503及失败500脱敏',async()=>{
 let available=true,fail=false,calls=0
 const app=Fastify();installHttpErrorHandler(app)
 registerAdminPerceptionExportRoute(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')return reply.code(req.headers.authorization?403:401).send({detail:'拒绝访问'})},available:()=>available,read:async(hours=0n)=>{calls++;if(fail)throw new Error('/tmp/synthetic-secret token=syntheticsecretvalue');return {events:[{ts:1,u:'syntheti',text:'中文😀'}],filename:`perception_events_${hours||'all'}h.json`}}})
 try{
  const url='/api/v1/admin/perception/export',headers={authorization:'admin'}
  assert.equal((await app.inject(url)).statusCode,401);assert.equal((await app.inject({url,headers:{authorization:'user'}})).statusCode,403);assert.equal(calls,0)
  for(const [query,filename] of [['','all'],['?hours=1.0','1'],['?hours=-1','-1'],['?hours=1_0','10'],['?hours=2&hours=3','3'],['?hours=999999999999999999999999','999999999999999999999999']]){
   const response=await app.inject({url:url+query,headers});assert.equal(response.statusCode,200)
   assert.equal(response.headers['content-disposition'],`attachment; filename="perception_events_${filename}h.json"`)
   assert.match(String(response.headers['content-type']),/^application\/json; charset=utf-8$/)
   assert.deepEqual(response.json(),[{ts:1,u:'syntheti',text:'中文😀'}]);assert.match(response.body,/\n /)
  }
  for(const query of ['?hours=bad','?hours=1.1','?hours=1e2','?hours=１２'])assert.equal((await app.inject({url:url+query,headers})).statusCode,422)
  available=false;assert.equal((await app.inject({url,headers})).statusCode,503)
  available=true;fail=true;const failure=await app.inject({url,headers});assert.equal(failure.statusCode,500);assert.doesNotMatch(failure.body,/synthetic-secret|syntheticsecretvalue/)
 }finally{await app.close()}
})
