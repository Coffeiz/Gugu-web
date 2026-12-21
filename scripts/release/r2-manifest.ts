import { lstat, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { digest } from '../../packages/updater/src/integrity.ts'
import { parseManifest, releaseChannel, webImage, type ReleaseAsset } from '../../packages/updater/src/index.ts'
import { checkRelease } from './version.ts'

const [tag, directory, output, metadata] = process.argv.slice(2)
if (!tag || !directory || !output || !metadata) throw Error('需要发布标签、制品目录、清单路径和发布信息')
const { version, publishWeb, releaseTarget } = checkRelease('.', tag)
const files: ReleaseAsset[] = []
for (const name of (await readdir(directory)).sort()) {
  const path = join(directory, name)
  const stat = await lstat(path)
  if (!stat.isFile()) throw Error('发布目录仅允许普通文件')
  files.push({ name, size: stat.size, sha256: await digest(path) })
}
const image = publishWeb ? webImage(process.env.IMAGE_DIGEST ?? '') : undefined
const manifest = parseManifest({ schema: image ? 2 : 1, image, version, channel: releaseChannel(version), files })
if (files.some(file => file.name.endsWith('.tar')) || (releaseTarget !== 'web-host') !== files.some(file => file.name.endsWith('.exe')))
  throw Error('附件与发布目标不匹配')
const { publishedAt, body } = JSON.parse(await readFile(metadata, 'utf8'))
if (typeof publishedAt !== 'string' || !Number.isFinite(Date.parse(publishedAt)) || typeof body !== 'string')
  throw Error('发布信息无效')
await writeFile(output, JSON.stringify({ ...manifest, published_at: publishedAt, release_notes: body.slice(0, 32000) }, null, 2) + '\n', { flag: 'wx' })
