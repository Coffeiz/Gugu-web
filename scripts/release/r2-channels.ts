import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compareVersions, isProductVersion, releaseChannel } from '../../packages/updater/src/version.ts'

// 从已完成的版本归档重建索引，补发旧版本时仍以产品版本排序。
const [listing, directory] = process.argv.slice(2)
if (!listing || !directory) throw Error('需要对象列表和输出目录')
const keys: unknown = JSON.parse(await readFile(listing, 'utf8'))
if (!Array.isArray(keys)) throw Error('无效的对象列表')
const versions = { stable: [] as string[], beta: [] as string[] }
for (const key of keys) {
  if (typeof key !== 'string') throw Error('无效的对象名称')
  const version = /^releases\/v([^/]+)\/manifest\.json$/.exec(key)?.[1]
  if (isProductVersion(version)) versions[releaseChannel(version)].push(version)
}
for (const [channel, entries] of Object.entries(versions)) {
  if (!entries.length) continue
  entries.sort((a, b) => compareVersions(b, a))
  await writeFile(join(directory, channel + '.json'), JSON.stringify({ schema: 1, channel, versions: entries }) + '\n')
}
