import { randomUUID } from 'node:crypto'
import { link, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { deviceIdSchema } from '@gugu/auth/contracts'

const inFlightDeviceIds = new Map<string, Promise<string>>()

/** 在现有 Desktop 数据目录中保存安装级标识，供登录和同步复用。 */
export function getDesktopDeviceId(dataDirectory: string): Promise<string> {
  const existing = inFlightDeviceIds.get(dataDirectory)
  if (existing) return existing
  const task = loadOrRepairDesktopDeviceId(dataDirectory).finally(() => {
    if (inFlightDeviceIds.get(dataDirectory) === task) inFlightDeviceIds.delete(dataDirectory)
  })
  inFlightDeviceIds.set(dataDirectory, task)
  return task
}

async function loadOrRepairDesktopDeviceId(dataDirectory: string): Promise<string> {
  const path = join(dataDirectory, 'device-id')
  const read = async () => deviceIdSchema.parse((await readFile(path, 'utf8')).trim())
  let replaceInvalid = false
  try {
    return await read()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      replaceInvalid = false
    } else if (error instanceof Error && error.name === 'ZodError') {
      // 文件内容不符合当前 schema（损坏或未来格式变更）时，原子替换为新 ID 避免用户手动清理。
      replaceInvalid = true
    } else {
      throw error
    }
  }

  const id = randomUUID()
  const temporary = path + '.' + id
  await writeFile(temporary, id + '\n', { flag: 'wx', mode: 0o600 })
  try {
    if (replaceInvalid) {
      await rename(temporary, path)
      return id
    }
    // 原子发布且不覆盖并发调用已写入的 ID。
    await link(temporary, path)
    return id
  } catch (error) {
    if (!replaceInvalid && (error as NodeJS.ErrnoException).code === 'EEXIST') return await read()
    throw error
  } finally {
    await unlink(temporary).catch(() => {})
  }
}
