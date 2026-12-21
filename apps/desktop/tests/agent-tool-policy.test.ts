import { describe, expect, it } from 'vitest'
import { desktopAgentToolPolicy } from '../src/main/agent/tool-policy.js'

describe('desktop Agent 工具策略', () => {
  it('将本地文件回收站工具交给桌面 Shell 处理', () => {
    expect(desktopAgentToolPolicy()).toEqual({ disabledTools: [
      'delete_file', 'delete_folder', 'list_trash', 'restore_file', 'restore_folder', 'permanent_delete',
    ] })
  })
})

describe('桌面文件库自动批准', () => {
  it.each(['file', 'folder'])('仅对已授权且版本一致的 %s 自动移入废纸篓', async kind => {
    const { createDesktopFileTools } = await import('../src/main/agent/runtime/file-tools.js')
    const { resolve } = await import('node:path')
    let allowed = true
    let version = 'v1'
    let attempts = 0
    const { deleteItem } = await createDesktopFileTools({
      db: {} as Parameters<typeof createDesktopFileTools>[0]['db'],
      interactive: true,
      authorizeTrash: async () => allowed,
      authorizeShell: async () => false,
      authorize: async () => true,
      authorizeWrite: async () => true,
      digest: String,
      readDesktopShellPreferences: async () => ({ automaticMode: true, shellEnabled: false, dangerousEnabled: false }),
      resolveReferencedFile: async () => null,
      moveShellTargetToTrash: async () => { throw new Error('文件库操作不得依赖 Shell') },
      async hostRequest(method, params) {
        expect(method).toBe('agent.files.deleteItem')
        if (!params.expected) return 'v1'
        attempts++
        return params.expected === version
      },
    })
    const input = { kind, path: resolve('示例') }
    const run = () => deleteItem.execute(input, {
      identity: { ownerId: 'owner', sessionId: '1', runId: 'run' }, signal: new AbortController().signal,
      resolution: null, roundId: 'round', async execute(): Promise<never> { throw new Error('不应执行 Shell') },
    }, { id: 'call', name: 'delete_item', input })
    expect(await run()).toMatchObject({ successful: true, mutated: true })
    version = 'v2'
    expect(await run()).toMatchObject({ successful: false, mutated: false })
    allowed = false
    expect(await run()).toMatchObject({ successful: false, mutated: false })
    expect(attempts).toBe(2)
  })
})
