import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../../../../src/app.js'
import { createWebAgentPromptReader, readWebAgentImPrompt } from '../../../../src/modules/agent/context/prompts.js'

test('Web Host 默认加载 Core 的完整对话提示词', () => {
  const prompts = createWebAgentPromptReader()()
  assert.deepEqual(Object.keys(prompts), ['base', 'persona', 'skills', 'policy'])
  for (const prompt of Object.values(prompts)) assert.ok(prompt.trim().length > 0)
})

test('Node IM 维护入口可读取随包发布的三种提示词', async () => {
  const prompts = await Promise.all([
    readWebAgentImPrompt('group_compress'),
    readWebAgentImPrompt('group_reflection'),
    readWebAgentImPrompt('member_reflection'),
  ])
  assert.equal(new Set(prompts).size, 3)
  for (const prompt of prompts) assert.ok(prompt.trim().length > 0)
})

test('管理员无法通过旧接口读取或修改系统提示词', async () => {
  const app = createApp({
    appName: '合成应用',
    isReady: async () => true,
    adminAuth: {
      registerRoutes() {},
      async verifyAdmin() { return true },
      async requireAdmin() {},
    },
  })
  const url = '/api/v1/admin/agent/prompts'
  try {
    assert.equal((await app.inject({ url })).statusCode, 404)
    assert.equal((await app.inject({ url: `${url}/persona` })).statusCode, 404)
    assert.equal((await app.inject({
      method: 'PUT', url: `${url}/persona`, payload: { content: '合成提示词' },
    })).statusCode, 404)
  } finally {
    await app.close()
  }
})
