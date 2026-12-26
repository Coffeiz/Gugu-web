import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { fileWorkspaces } from '../src/main/modules/files/workspaces'
import { smbShareUrl } from '../src/main/platform/macos/smb-workspaces'

it('SMB 重连只发起一次连接，合并并发浏览并把下一次请求留给稍后的手动重试', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-smb-workspace-'))
  const registry = join(directory, 'workspaces.json')
  const url = 'smb://synthetic.invalid/share'
  const mountPath = '/Volumes/synthetic-share'
  const id = 'desktop:aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
  const mounts = vi.fn<() => Promise<{ url: string; path: string }[]>>().mockResolvedValue([])
  const connect = vi.fn(async (_url: string) => {})
  const firstPoll = Promise.withResolvers<void>()
  let clock = 0
  const now = vi.spyOn(performance, 'now').mockImplementation(() => clock)
  const wait = vi.fn(async (_ms: number) => {})
    .mockImplementationOnce(() => firstPoll.promise)
  const workspace = fileWorkspaces(join(directory, 'files'), registry, undefined, {
    mounts, connect, delay: wait,
  })
  try {
    await writeFile(registry, JSON.stringify([{ id, name: '合成工作区', root: mountPath, smb: { url, mountPath } }]))
    const binding = await workspace.get(id)
    const browsing = expect(workspace.prepareBrowse(binding)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    await vi.waitFor(() => expect(wait).toHaveBeenCalledOnce())
    const concurrent = expect(workspace.prepareBrowse(binding, true)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    firstPoll.resolve()
    await Promise.all([browsing, concurrent])
    expect(connect.mock.calls).toEqual([[url]])
    const polls = wait.mock.calls.map(([ms]) => ms)
    expect(polls.length).toBeGreaterThan(1)
    expect(polls.slice(1).every((interval, index) => interval > polls[index]!)).toBe(true)

    clock = 1000
    await expect(workspace.prepareBrowse(binding, true)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    expect(connect.mock.calls).toEqual([[url]])

    // 后台刷新即使过了等待窗口也不会重新弹出认证框。
    clock = 60_000
    await expect(workspace.prepareBrowse(binding)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    expect(connect.mock.calls).toEqual([[url]])

    mounts.mockResolvedValueOnce([]).mockResolvedValue([{ path: mountPath, url }])
    await expect(workspace.prepareBrowse(binding, true)).resolves.toBeUndefined()
    expect(connect.mock.calls).toEqual([[url], [url]])

    connect.mockClear()
    await expect(workspace.prepareBrowse(binding)).resolves.toBeUndefined()
    expect(connect).not.toHaveBeenCalled()

    mounts.mockResolvedValue([{ path: mountPath, url: 'smb://synthetic.invalid/other' }])
    await expect(workspace.prepareBrowse(binding)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    expect(connect).not.toHaveBeenCalled()

    // 已成功挂载过，之后重新断开就可以自动发起新的一轮连接。
    mounts.mockResolvedValue([])
    await expect(workspace.prepareBrowse(binding)).rejects.toMatchObject({ code: 'workspace_unavailable' })
    expect(connect.mock.calls).toEqual([[url]])
  } finally {
    now.mockRestore()
    await rm(directory, { recursive: true, force: true })
  }
})

it('共享地址不保存 SMB 凭据', () => {
  expect(smbShareUrl('smb://synthetic-user:synthetic-password@synthetic.invalid/share'))
    .toBe('smb://synthetic.invalid/share')
})
