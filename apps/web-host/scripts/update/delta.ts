// 仅在发布机和宿主机运行。补丁清单摘要必须由管理员通过可信渠道独立固定。
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)
const digest = async (file: string) => {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest('hex')
}

export async function pack(base: string, target: string, patch: string) {
  const size = (await stat(target)).size
  if (Math.max(size, (await stat(base)).size) > 2 ** 30) throw new Error('当前差分包仅支持不超过 1 GiB 的镜像归档')
  await run('zstd', ['-1', '--single-thread', '--patch-from=' + base, target, '-o', patch])
  const manifest = { base: await digest(base), target: await digest(target), patch: await digest(patch), size }
  await writeFile(patch + '.json', JSON.stringify(manifest), { flag: 'wx' })
  return digest(patch + '.json')
}

export async function inspectPatch(base: string, patch: string, pin: string) {
  const data = await readFile(patch + '.json')
  if (createHash('sha256').update(data).digest('hex') !== pin) throw new Error('补丁清单摘要不匹配')
  const manifest = JSON.parse(data.toString())
  if (!Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > 2 ** 30
      || manifest.base !== await digest(base) || manifest.patch !== await digest(patch))
    throw new Error('旧镜像归档或补丁不匹配')
  return { target: String(manifest.target), size: Number(manifest.size), bytes: (await stat(patch)).size }
}

export async function restore<T>(base: string, patch: string, pin: string, consume: (tar: string) => Promise<T>) {
  const manifest = await inspectPatch(base, patch, pin)
  const stage = await mkdtemp(join(process.cwd(), '.restore-'))
  try {
    const tar = join(stage, 'image.tar')
    await run('zstd', ['-d', '--long=30', '--patch-from=' + base, patch, '-o', tar])
    if ((await stat(tar)).size !== manifest.size || await digest(tar) !== manifest.target)
      throw new Error('还原镜像未通过摘要校验')
    return await consume(tar)
  } finally { await rm(stage, { recursive: true, force: true }) }
}
