import assert from 'node:assert/strict'
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import Fastify from 'fastify'
import {temporarySmtp} from '../fixtures/temporary-smtp.js'
import {createSmtpFileProbe,registerSmtpProbeRoute} from '../../../src/modules/admin/smtp.js'

test('管理员SMTP真实TLS/STARTTLS、无认证/密码回退、动态只读配置符合契约',async()=>{
 const root=await mkdtemp(join(tmpdir(),'smtp-probe-')),path=join(root,'override.json')
 const relay=await temporarySmtp(root),{cert,received}=relay
 const settings={host:'127.0.0.1',port:relay.port,user:'sender@example.test',password:'synthetic-secret',from_addr:'测试咕咕',test_to_addr:'recipient@example.test',to_addr:'fallback@example.test'}
 await writeFile(path,JSON.stringify({smtp:settings,db:{preserve:true}}));const original=await readFile(path,'utf8')
 const env={SMTP:JSON.stringify({...settings,host:'wrong.example.test'}),smtp__host:'127.0.0.1',SSL_CERT_FILE:cert}
 const app=Fastify();registerSmtpProbeRoute(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')await reply.code(401).send({detail:'需要管理员认证'})},probe:createSmtpFileProbe(env,path)})
 const body={host:'',port:0,user:'',to_addr:''},call=(payload:object,auth='admin')=>app.inject({method:'POST',url:'/api/v1/admin/config/test-smtp',headers:{authorization:auth},payload})
 try{
  assert.equal((await call(body,'')).statusCode,401);assert.equal(received.length,0)
  assert.equal((await call({})).statusCode,422)
  for(const patch of [{host:null},{user:12},{port:1.5},{port:'2e3'},{use_ssl:[]},{use_ssl:null},{to_addr:[]}])assert.equal((await call({...body,...patch})).statusCode,422)

  const node=(await call(body)).json();assert.equal(node.ok,true)
  assert.equal(received.length,1);for(const msg of received){assert.equal(msg.encrypted,true);assert.equal(Buffer.from(msg.auth[0]!.split(' ')[2]!,'base64').toString(),'\0sender@example.test\0synthetic-secret');assert.match(msg.from,/sender@example\.test/);assert.match(msg.to[0]!,/recipient@example\.test/)}
  const data=received[0]!.data.toString()
  assert.match(data,/Content-Type: text\/plain/i)
  assert.match(data,/Content-Type: text\/html/i)
  assert.equal((data.match(/Content-Type: image\/png/gi)??[]).length,2)
  assert.equal(await readFile(path,'utf8'),original,'SMTP测试必须保持原JSON及其他配置段原样')
  const previous=received.length
  assert.equal((await call({...body,to_addr:'recipient@example.test\nBcc: intruder@example.test'})).json().ok,false)
  assert.equal(received.length,previous,'非法邮件头不得发送')
  relay.implicit=false;await writeFile(path,JSON.stringify({smtp:{...settings,user:'',password:'',from_addr:'sender@example.test',test_to_addr:'',to_addr:'fallback@example.test'}}))
  assert.equal((await call({...body,use_ssl:'NO'})).json().ok,true);assert.equal(received.length,2);for(const msg of received.slice(1)){assert.deepEqual(msg.auth,[]);assert.equal(msg.encrypted,true);assert.match(msg.to[0]!,/fallback@example\.test/)}
  relay.advertiseStartTls=false;assert.equal((await call({...body,use_ssl:false})).json().ok,false);assert.equal(received.length,2,'服务端不支持STARTTLS时不能降级发送或认证');relay.advertiseStartTls=true
  relay.implicit=true
  await writeFile(path,JSON.stringify({smtp:{},db:{preserve:true}}))
  assert.equal((await call({...body,port:String(settings.port)+'.0',use_ssl:'YES'})).json().ok,true)
  assert.equal(received.length,3,'override缺省字段应遵循SMTP JSON与nested环境优先级')
  const untrusted=Fastify();registerSmtpProbeRoute(untrusted,{requireAdmin:async()=>{},probe:createSmtpFileProbe({SMTP:JSON.stringify(settings)},path)})
  const rejected=await untrusted.inject({method:'POST',url:'/api/v1/admin/config/test-smtp',payload:body});assert.equal(rejected.json().ok,false);assert.equal(received.length,3,'不能绕过证书验证发送');await untrusted.close()
  relay.implicit=true;relay.rejectAuth=true;await writeFile(path,original);const failed=await call(body);assert.equal(failed.statusCode,200);assert.equal(failed.json().ok,false);assert.equal(failed.body.includes('synthetic-secret'),false)
  await writeFile(path,JSON.stringify({smtp:{host:'',test_to_addr:''}}));const blankApp=Fastify();registerSmtpProbeRoute(blankApp,{requireAdmin:async()=>{},probe:createSmtpFileProbe({SSL_CERT_FILE:cert},path)});assert.deepEqual((await blankApp.inject({method:'POST',url:'/api/v1/admin/config/test-smtp',payload:body})).json(),{ok:false,message:'SMTP 服务器未配置'});await blankApp.close()
  await writeFile(path,JSON.stringify({smtp:{...settings,test_to_addr:'',to_addr:''}}));const missingTo=Fastify();registerSmtpProbeRoute(missingTo,{requireAdmin:async()=>{},probe:createSmtpFileProbe({SSL_CERT_FILE:cert},path)});assert.deepEqual((await missingTo.inject({method:'POST',url:'/api/v1/admin/config/test-smtp',payload:body})).json(),{ok:false,message:'收件人地址未配置'});await missingTo.close()
  await writeFile(path,'broken');assert.equal((await call(body)).statusCode,503);assert.equal(await readFile(path,'utf8'),'broken')
 }finally{await app.close();await relay.close();await rm(root,{recursive:true,force:true})}
})
