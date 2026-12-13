import assert from 'node:assert/strict'
import test from 'node:test'
import {createHash} from 'node:crypto'
import {renderEmailPreview} from '@gugu/core/email-preview'

test('预览替换整份HTML中CID字面量的替换，纯文本保留原值',()=>{
 const draft={subject:'CID兼容',title:'cid:gugu-logo-mark',preheader:'cid:gugu-logo-wordmark',body:'第一行 cid:gugu-logo-mark\n第二行 cid:gugu-logo-wordmark',sections:[{heading:'cid:gugu-logo-mark',text:'cid:gugu-logo-wordmark'}],actions:[{label:'cid:gugu-logo-mark',url:'https://example.invalid/cid:gugu-logo-wordmark'}]}
 const actual=renderEmailPreview(draft)
 assert.match(actual.html,/data:image\/png;base64,/)
 assert.match(actual.plain,/cid:gugu-logo-mark/);assert.match(actual.plain,/cid:gugu-logo-wordmark/)
 assert.doesNotMatch(actual.html,/cid:gugu-logo/)
})
