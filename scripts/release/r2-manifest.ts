import { lstat, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { digest } from '../../packages/updater/src/integrity.ts'
import { parseManifest, releaseChannel } from '../../packages/updater/src/index.ts'
import { checkRelease } from './version.ts'

const [tag, directory, output] = process.argv.slice(2)
if (!tag || !directory || !output) throw Error('需要发布标签、制品目录和清单路径')
const { version, publishWeb, releaseTarget } = checkRelease('.', tag)
const files = []
for (const name of (await readdir(directory)).sort()) {
  const path = join(directory, name)
  const stat = await lstat(path)
  if (!stat.isFile()) throw Error('发布目录仅允许普通文件')
  files.push({ name, size: stat.size, sha256: await digest(path) })
}
const manifest = parseManifest({ schema: 1, version, channel: releaseChannel(version), files })
if (publishWeb !== files.some(file => file.name.endsWith('.tar'))
  || (releaseTarget !== 'web-host') !== files.some(file => file.name.endsWith('.exe')))
  throw Error('附件与发布目标不匹配')
await writeFile(output, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
