import assert from 'node:assert/strict'
import test from 'node:test'
import Fastify from 'fastify'
import {renderEmailPreview} from '@gugu/core/email-preview'
import {registerAdminEmailPreviewRoute} from '../../../src/modules/admin/email.js'
import {installHttpErrorHandler} from '../../../src/http/errors.js'

const content={subject:' 项目 <进度> & "引号" ',title:' 标题😀 ',preheader:" 摘要 '安全' ",body:' 第一行\n<script>合成内容</script> ',sections:[{heading:' 分组 ',text:' 已完成\n下一步 & 验证 '},{text:' 无标题 '}],actions:[{label:' 打开 ',url:'https://example.invalid/a?x=1&y=2'},{label:' 联系 ',url:'mailto:synthetic@example.invalid'}]}

test('完整邮件预览与10色板、5模板及内嵌PNG资源校验',()=>{
 const drafts=[]
 for(const theme of ['light','dark'])for(const palette of ['cafe','neutral','red','blue','green'])drafts.push({...content,theme,palette})
 for(const template of ['notification','reminder','report','security','test'])drafts.push({...content,template,title:content.subject,preheader:'',sections:[],actions:[]})
 drafts.push({...content,subject:' ',title:' ',body:' ',preheader:' ',sections:[],actions:[]})
 for(const [index,draft] of drafts.entries()){
  const actual=renderEmailPreview(draft)
  assert.equal(typeof actual.plain,'string')
  if(index<15)assert.match(actual.plain,/第一行/)
  assert.match(actual.html,/<html/)
  assert.equal((actual.html.match(/data:image\/png;base64,/g)||[]).length,2)
  assert.doesNotMatch(actual.html,/<script>|cid:gugu/)
 }
})

test('管理员鉴权、输入边界和renderer的400错误',async()=>{
 const app=Fastify();installHttpErrorHandler(app);let calls=0
 registerAdminEmailPreviewRoute(app,{requireAdmin:async(req,reply)=>{if(req.headers.authorization!=='admin')return reply.code(req.headers.authorization?403:401).send({detail:'拒绝访问'})},render:draft=>{calls++;return renderEmailPreview(draft)}})
 try{
  const url='/api/v1/admin/email/preview'
  assert.equal((await app.inject({method:'POST',url,payload:content})).statusCode,401)
  assert.equal((await app.inject({method:'POST',url,payload:content,headers:{authorization:'user'}})).statusCode,403);assert.equal(calls,0)
  const drafts=[content,{...content,translations:{'en-US':{...content,body:'translated'}}},
   {...content,body:'😀'.repeat(20000),sections:[],actions:[]},
   {...content,title:'😀'.repeat(201)},{...content,title:''},{...content,title:7},
   {...content,theme:'glass'},{...content,palette:'purple'},{...content,template:'custom'},
   {...content,sections:[{text:' '}]},{...content,actions:[{label:' ',url:'https://example.invalid'}]},
   {...content,actions:[{label:'点击',url:'javascript:alert(1)'}]},
   {...content,actions:[{label:'点击',url:'https://example.invalid/\npath'}]},
   {...content,actions:[{label:'点击',url:'http:relative'}]},
   {...content,actions:[{label:'点击',url:'http://[broken'}]},
   ...['https://[::1]:not-a-port/a','https://[v1.synthetic]/a','https://[fe80::1%eth0]/a','https://exa mple.invalid/a','https://user:pass@example.invalid:999999/a','MAILTO:synthetic@example.invalid'].map(url=>({...content,actions:[{label:'打开',url}]})),
   {...content,sections:Array.from({length:9},()=>({text:'内容'}))},
   {...content,translations:{'de-DE':content}}, {...content,translations:{'en-US':{subject:'无正文'}}},
   {...content,translations:null},{...content,actions:null},{...content,sections:[null]},
   {...content,preheader:null},{...content,body:' '.repeat(20001)}]
  for(const [index,payload] of drafts.entries()){
   const response=await app.inject({method:'POST',url,payload,headers:{authorization:'admin'}})
   const expected=index<=2||(index>=15&&index<=20)?200:index>=9&&index<=14?400:422
   assert.equal(response.statusCode,expected,'邮件草稿 '+index)
   if(expected===200){
    assert.match(response.json().html,/<html/)
    assert.doesNotMatch(response.json().html,/<script>/)
   }
  }
 }finally{await app.close()}
})
