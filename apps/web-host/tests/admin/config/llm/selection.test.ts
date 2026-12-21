import assert from 'node:assert/strict'
import test from 'node:test'
import { createLlmPresetSelection } from '../../../../../../packages/core/src/agent/config/llm-preset-selection.js'

test('旧激活项优先排列，管理员可移除任意预设，不再维护全局激活字段',async()=>{
 const items=[{id:'a'},{id:'b'},{id:'c'}]
 const doc={ai_presets:{active_id:'c',items},other:true}
 const operations=createLlmPresetSelection(async work=>work(doc),async()=>0)
 await operations.delete('b')
 assert.deepEqual(doc,{ai_presets:{items:[{id:'c'},{id:'a'}]},other:true})
 await operations.delete('c')
 await operations.delete('a')
 assert.deepEqual(doc.ai_presets.items,[])
 await assert.rejects(()=>operations.delete('missing'),/预设不存在/)
})

test('状态失效失败时配置已提交，保存失败不调用状态清理', async () => {
  const document = { ai_presets: { items: [{ id: 'a', model: '甲' }] } }
  let invalidations = 0
  const operations = createLlmPresetSelection(async work => work(document), async () => {
    invalidations++
    throw new Error('合成状态清理失败')
  })
  await assert.rejects(() => operations.delete('a'), /合成状态清理失败/)
  assert.deepEqual(document.ai_presets.items, [])
  const failed = createLlmPresetSelection(async () => { throw new Error('合成保存失败') }, async () => ++invalidations)
  await assert.rejects(() => failed.delete('a'))
  assert.equal(invalidations, 1)
})
