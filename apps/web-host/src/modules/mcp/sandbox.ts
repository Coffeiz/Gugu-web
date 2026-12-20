import { openBubblewrapStdio } from '@gugu/sandbox/linux/stdio'
import { pinSandboxDirectory } from '../sandbox/directory.js'
import { workspaceDirectoryPath } from '../workspaces/roots.js'

/** 两个 stdio 入口共用固定目录，绝不把配置中的路径或代理当作授权。 */
export function createMcpSandboxSpawner(options: {
  storageRoot: string
  rootfs?: string
  authorize(owner: string): Promise<boolean>
}) {
  return async ({ owner, command }: { owner: string; command: string }) => {
    const authorizeRunning = () => options.authorize(owner)
    try {
      if (!options.rootfs || !await authorizeRunning()) throw new Error('沙盒未就绪')
      const key = workspaceDirectoryPath(owner, 'default')
      const directory = await pinSandboxDirectory(options.storageRoot, owner, key)
      try {
        return await openBubblewrapStdio({ rootfs: options.rootfs, directory, command, authorizeRunning })
      } finally {
        // spawn 已把目录 FD 复制到子进程，父进程无需为常驻 MCP 保留整条目录链。
        await directory.close()
      }
    } catch {
      throw new Error('MCP stdio 隔离运行能力不可用')
    }
  }
}
