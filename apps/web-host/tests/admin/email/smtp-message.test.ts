import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import test from 'node:test'
import {smtpTestMessage} from '@gugu/core/email/smtp-test'

test('SMTP 测试邮件包含纯文本、HTML 和两张可内嵌 PNG',()=>{
 const message=smtpTestMessage()
 assert.ok(message.plain.trim())
 assert.ok(message.subject.trim())
 assert.equal(message.images.length,2)
 for(const image of message.images){
  assert.ok(message.html.includes('cid:'+image.cid))
  assert.equal(Buffer.from(image.base64,'base64').subarray(1,4).toString(),'PNG')
 }
})
