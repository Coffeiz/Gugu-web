import { expect, it, vi } from 'vitest'
import { createDesktopHostRpcDispatcher, isAllowedDesktopAgentHostRequest } from '../../src/runtime/desktop-host-method-policy.js'

it('仅放行桌面 Agent 明确声明的宿主请求', () => {
  for (const method of [
    'agent.email.accounts',
    'agent.email.attachments',
    'agent.email.send',
    'agent.tools.policy',
    'agent.media.imageGeneration',
    'agent.media.generateCloudImage',
    'agent.media.transcribe',
    'agent.files.resolveDroppedReference',
    'agent.files.saveAttachment',
    'agent.files.recordSkillHistory',
    'agent.files.acquireSkillLock',
    'agent.files.releaseSkillLock',
    'agent.im.sendAttachment',
    'agent.im.sendLinks',
    'agent.files.workspaceRoot',
  ]) expect(isAllowedDesktopAgentHostRequest(method)).toBe(true)

  for (const method of ['agent.email.delete', 'agent.email.send.raw', 'agent.sessions.delete', 'agent.files.recordSkillHistory.raw', 'agent.files', 'agent.media.imageGeneration.raw', 'agent.media.generateCloudImage.raw'])
    expect(isAllowedDesktopAgentHostRequest(method)).toBe(false)
})

it('宿主按同一份契约分发，Core 直连能力仍不会开放给 Worker', async () => {
  const workerHandler = vi.fn(() => '生图配置')
  const coreHandler = vi.fn(() => true)
  const dispatch = createDesktopHostRpcDispatcher({
    'agent.media.imageGeneration': workerHandler,
    'agent.memory.compaction.delegated': coreHandler,
  }, () => { throw new Error('未注册的 RPC') })
  const signal = new AbortController().signal
  const params = {}
  const workerMethod = 'agent.media.imageGeneration'
  const coreMethod = 'agent.memory.compaction.delegated'

  expect(isAllowedDesktopAgentHostRequest(workerMethod)).toBe(true)
  await expect(dispatch({ method: workerMethod, params, signal })).resolves.toBe('生图配置')
  expect(workerHandler).toHaveBeenCalledWith(params, signal, workerMethod)
  expect(isAllowedDesktopAgentHostRequest(coreMethod)).toBe(false)
  await expect(dispatch({ method: coreMethod, params, signal })).resolves.toBe(true)

  for (const method of ['agent.media.imageGeneration.raw', 'constructor', '__proto__']) {
    expect(isAllowedDesktopAgentHostRequest(method)).toBe(false)
    await expect(dispatch({ method, params, signal })).rejects.toThrow('未注册的 RPC')
  }
  await expect(dispatch({ method: 'agent.media.generateCloudImage', params, signal })).rejects.toThrow('未注册的 RPC')
})

it('浏览器预览绑定未声明的方法时立即失败', () => {
  const handlers = {
    'agent.tools.policy': () => ({}),
    'agent.media.imageGeneration.raw': () => null,
  }
  expect(() => createDesktopHostRpcDispatcher(handlers, () => { throw new Error() }))
    .toThrow('桌面宿主绑定了未声明的 RPC 方法')
})
