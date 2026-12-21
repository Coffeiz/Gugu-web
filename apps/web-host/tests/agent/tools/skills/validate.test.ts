import { normalizeUserSkill } from '../../../../../../packages/core/src/agent/skills/user-validation.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

const digest = (body:string) => createHash('sha256').update(body).digest('hex').slice(0,16)
test('用户技能规范化正文、分类和关联工具，并拒绝未知工具', () => {
 const result = normalizeUserSkill({name:'  合成技能 ',description_short:' 摘要 ',description_long:'  ',category:' PERSONAL ',body:' 正文 ',related_tools:[' web_search ','web_search','mcp_remote']},new Set(['web_search']),digest)
 assert.equal(result.name,'合成技能'); assert.equal(result.body,'正文'); assert.equal(result.description_long,null)
 assert.equal(result.category,'personal'); assert.deepEqual(result.related_tools,['web_search','mcp_remote']); assert.equal(result.content_digest,digest('正文'))
 assert.throws(()=>normalizeUserSkill({name:'a',description_short:'b',description_long:null,category:'personal',body:'x',related_tools:['unknown']},new Set(),digest))
 assert.throws(()=>normalizeUserSkill({name:'a',description_short:'b',description_long:null,category:'invalid',body:'x',related_tools:[]},new Set(),digest))
})
