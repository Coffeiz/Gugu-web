import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseManifest } from '../../packages/updater/src/manifest.ts'
import { compareVersions, isProductVersion, releaseChannel } from '../../packages/updater/src/version.ts'

const limits = { stable: 5, beta: 3 }

export function planRetention(keys: unknown, tag: string) {
  if (!Array.isArray(keys) || !keys.includes(`releases/${tag}/manifest.json`))
    throw Error('未找到本次发布清单，停止更新索引和清理')
  const versions = { stable: new Set<string>(), beta: new Set<string>() }
  for (const key of keys) {
    if (typeof key !== 'string') throw Error('无效的对象名称')
    const version = /^releases\/v([^/]+)\/manifest\.json$/.exec(key)?.[1]
    if (isProductVersion(version)) versions[releaseChannel(version)].add(version)
  }
  const expired: string[] = []
  const indexes = (['stable', 'beta'] as const).flatMap(channel => {
    const sorted = [...versions[channel]].sort((a, b) => compareVersions(b, a))
    expired.push(...sorted.slice(limits[channel]))
    return sorted.length ? [{ schema: 1, channel, versions: sorted.slice(0, limits[channel]) }] : []
  })
  return { indexes, expired }
}

export function archiveKeys(version: string, input: unknown) {
  const manifest = parseManifest(input)
  if (manifest.version !== version) throw Error('发布清单版本与目录不匹配')
  // 最后删除清单，中断后仍能识别该版本并重试。
  return [...manifest.files.map(file => file.name), 'manifest.json']
    .map(name => `releases/v${version}/${name}`)
}

if (import.meta.main) {
  const { R2_BUCKET: bucket, R2_ENDPOINT: endpoint, GITHUB_REF_NAME: tag } = process.env
  const directory = process.argv[2]
  if (!bucket || !endpoint || !tag || !directory) throw Error('缺少 R2 发布参数')
  const aws = (...args: string[]) => execFileSync('aws', [...args, '--endpoint-url', endpoint], { encoding: 'utf8' })
  const listing = aws('s3api', 'list-objects-v2', '--bucket', bucket, '--prefix', 'releases/',
    '--query', 'Contents[].Key', '--output', 'json')
  const { indexes, expired } = planRetention(JSON.parse(listing), tag)
  const root = `s3://${bucket}/`
  for (const index of indexes) {
    await writeFile(join(directory, index.channel + '.json'), JSON.stringify(index) + '\n')
  }
  // 两个渠道索引都上传成功后，才允许删除旧制品。
  aws('s3', 'cp', directory, root + 'channels/', '--recursive', '--cache-control', 'no-cache', '--only-show-errors')
  for (const version of expired) {
    const data = aws('s3', 'cp', root + `releases/v${version}/manifest.json`, '-', '--only-show-errors')
    const keys = archiveKeys(version, JSON.parse(data))
    console.log(`清理 R2 过期版本 v${version}，共 ${keys.length} 个对象`)
    for (const key of keys) aws('s3api', 'delete-object', '--bucket', bucket, '--key', key)
  }
}
