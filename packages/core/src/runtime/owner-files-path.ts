import { realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { dataContext } from '../contracts/index.js'

export function ownerFilesPath(root: string, ownerId: string) {
  const owner = dataContext(ownerId).ownerId
  const desktopRoot = process.env.GUGU_DESKTOP_MEMORY_ROOT
  if (owner !== process.env.GUGU_DESKTOP_LOCAL_OWNER_ID || !desktopRoot)
    return join(root, owner)
  if (resolve(root) === resolve(desktopRoot)) return join(root, 'local')
  // 文件撤销和宿主路径验证可能传入已经解析过符号链接的根路径。
  try {
    if (realpathSync(root) === realpathSync(desktopRoot)) return join(root, 'local')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return join(root, owner)
}
