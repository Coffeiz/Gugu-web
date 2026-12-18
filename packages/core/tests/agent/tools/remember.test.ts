import { expect, it } from 'vitest'
import { createRememberTool } from '../../../src/agent/tools/memory/index.js'
import { createToolRegistry } from '../../../src/agent/tools/registry.js'
import type { MemoryRow } from '../../../src/agent/memory/remember.js'

it('先按相似文本忘记，再记录新画像，按实际相似差异生成回执', async () => {
  const identity = { ownerId: '小北', sessionId: '1', runId: 'run' }
  let rows: MemoryRow[] = [{ type: 'address', text: '以前住在杭州附近', ts: 1 }]
  const tool = createRememberTool({
    async mutate(receipt, input, signal, edit) {
      expect(receipt).toEqual({ ...identity, roundId: 'round', toolCallId: 'record' })
      signal.throwIfAborted()
      expect(input.target).toBe('profile')
      const result = edit(rows)
      rows = result.rows
      return { kind: 'completed', successful: true, mutated: true, value: result.value }
    },
    async reconcile() { return { kind: 'unknown' } },
  }, () => 2)
  const registry = createToolRegistry({ authorize: async candidate => candidate.ownerId === identity.ownerId, tools: [tool] })
  const scope = { identity, roundId: 'round', signal: new AbortController().signal, resolution: null,
    execute: async () => { throw new Error('不执行进程') } }
  const dispatch = (input: unknown) => registry.tools.dispatch({ id: 'record', name: 'remember', input }, scope)
  expect(await dispatch({ text: ' 现在住在苏州 ', type: 'address', remove: ['以前住在杭州'] })).toMatchObject({ value: {
    success: true, added: 1, removed: 1, target: 'profile', remembered: '现在住在苏州',
  } })
  expect(rows).toEqual([{ type: 'address', text: '现在住在苏州', ts: 2 }])
  expect(await dispatch({ text: ' ' })).toMatchObject({ successful: false, mutated: false })
})

it('同义行为记录保留身份并更新置信度和重要度，删除时返回实际影响', async () => {
  const { applyRememberEdit } = await import('../../../src/agent/memory/remember.js')
  const before = [{ id: 'synthetic', text: '部署之前先运行扫描', kind: 'inferred', conf: 0.93, imp: 3, ts: 1 }]
  const updated = applyRememberEdit(before, {
    target: 'pattern', text: '部署之前先运行扫描', importance: 5, remove: [],
  }, 2, () => { throw new Error('相似条目须保留身份') })
  expect(updated.rows).toEqual([{ ...before[0], kind: 'observed', conf: 0.97, imp: 5, ts: 2 }])
  expect(updated.value).toMatchObject({ added: 0, removed: 0 })
  expect(applyRememberEdit(updated.rows, { target: 'pattern', text: '', remove: ['部署之前先运行扫描。'] }, 3, () => '')).toEqual({
    rows: [], value: { success: true, target: 'pattern', added: 0, removed: 1 },
  })
  expect(before[0]?.kind).toBe('inferred')
})

it('群主人默认写当前群画像，个人记忆必须显式选择，成员和越界输入不能写入', async () => {
  const identity = { ownerId: 'owner', sessionId: '1', runId: 'run' }
  const scope = { identity, roundId: 'round', signal: new AbortController().signal, resolution: null,
    execute: async () => { throw new Error('不执行进程') } }
  let groupId = 'alpha', authorized = true
  const rows = new Map<string, MemoryRow[]>()
  const port: import('../../../src/agent/tools/memory/index.js').RememberMemoryPort = {
    async mutate(_, input, _signal, edit) {
      const key = input.group?.scope_id ?? input.target
      const result = edit(rows.get(key) ?? [])
      rows.set(key, result.rows)
      return { kind: 'completed', successful: true, mutated: true, value: result.value }
    },
    async reconcile() { return { kind: 'unknown' } },
  }
  const personal = createRememberTool(port, () => 2)
  expect(personal.validate!({ scope: 'current_group', text: '测试' }).success).toBe(false)
  const tool = createRememberTool({ ...port, async resolveGroup() {
    return groupId ? { owner_user_id: identity.ownerId, platform: 'qq', bot_id: '7', scope_type: 'group', scope_id: groupId } : null
  } }, () => 2)
  const registry = createToolRegistry({ authorize: async () => authorized, tools: [tool] })
  const dispatch = (input: unknown) => registry.tools.dispatch({ id: 'write', name: 'remember', input }, scope)
  expect(await registry.capabilities(identity)).toMatchObject([{ name: 'remember', schema: { function: { parameters: {
    properties: { scope: { enum: ['current_group', 'private_memory'] } },
  } } } }])
  expect(await dispatch({ type: 'rule', text: '禁止剧透' })).toMatchObject({ successful: true, value: { scope: 'current_group' } })
  groupId = 'beta'
  await dispatch({ scope: 'current_group', remove: ['禁止剧透'], type: 'nature', text: '读书群' })
  await dispatch({ scope: 'private_memory', target: 'pattern', text: '周末读书' })
  for (const input of [{ target: 'pattern' }, { scope: 'private_memory', type: 'rule' }, { group_id: 'alpha' },
    { group: {} }, { scope: 'auto' }, { type: 'address' }]) await dispatch({ ...input, text: '越界' })
  groupId = ''
  expect(await dispatch({ text: '不可回退' })).toMatchObject({ successful: false })
  authorized = false
  expect(await registry.capabilities(identity)).toEqual([])
  await dispatch({ scope: 'private_memory', text: '成员越权' })
  expect(Object.fromEntries(rows)).toEqual({
    alpha: [{ type: 'rule', text: '禁止剧透', ts: 2 }], beta: [{ type: 'nature', text: '读书群', ts: 2 }],
    pattern: [expect.objectContaining({ text: '周末读书' })],
  })
})
