import { constants } from 'node:fs'
import { mkdir, open } from 'node:fs/promises'
import { normalizeOwnerId } from '../../shared/owner-context.js'

/** 逐层以 NOFOLLOW 固定 Linux 目录。至少持有到子进程继承句柄。 */
export async function pinSandboxDirectory(root: string, owner: string, key: string, initialize = false) {
  const segments = key.split('/')
  if (process.platform !== 'linux' || segments[0] !== normalizeOwnerId(owner)
    || segments.some(segment => !segment || segment === '.' || segment === '..' || segment.includes('\\') || segment.includes('\0')))
    throw new Error('沙盒目录无效')
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  let handle = await open(root, flags)
  try {
    for (const segment of segments) {
      const parent = handle
      const path = `/proc/self/fd/${parent.fd}/${segment}`
      try { handle = await open(path, flags) }
      catch (error) {
        if (!initialize || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        // mkdir 与后续 open 锚定同一个父目录句柄，拒绝并发替换产生的符号链接。
        try { await mkdir(path, { mode: 0o770 }) }
        catch (mkdirError) { if ((mkdirError as NodeJS.ErrnoException).code !== 'EEXIST') throw mkdirError }
        handle = await open(path, flags)
      }
      await parent.close()
    }
    return handle
  } catch (error) {
    await handle.close().catch(() => {})
    throw error
  }
}
