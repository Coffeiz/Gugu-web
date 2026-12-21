// npm 12.2.3 仍依赖 tar 7 的 Minipass 接口。仅在构建隔离镜像时转换调用点，
// 归档、路径校验与解压全部由 tar 8 执行。上游源码变化时中止构建。
import { readFileSync, writeFileSync } from 'node:fs'

function patch(file: string, before: string | RegExp, after: string) {
  const source = readFileSync(file, 'utf8')
  const result = source.replace(before, after)
  if (source === result) throw new Error('npm 接口已变化，请复核 tar 适配 ' + file)
  writeFileSync(file, result)
}

patch('node_modules/pacote/lib/dir.js', 'tar.c(options, files)',
  "require('node:stream').Readable.fromWeb(tar.c(options, files))")
patch('node_modules/pacote/lib/fetcher.js', /const extractor = tar\.x[\s\S]*?return p\n/,
  `return tar.x({ ...this.#tarxOptions({ cwd: dest }), input: tarball }).then(() => ({
      resolved: this.resolved,
      integrity: this.integrity && String(this.integrity),
      from: this.from,
    }))
`)
patch('lib/utils/tar.js', 'const stream = tar.t({', 'tar.listSync({ input: tarball,')
patch('lib/utils/tar.js', 'stream.end(tarball)', '')
patch('lib/commands/stage/download.js', /const stream = tar\.t[\s\S]*?stream\.end\(tarballData\)/,
  `tar.listSync({ input: tarballData, onEntry(entry) {
      if (entry.path === 'package/package.json') manifestJson = JSON.parse(entry.text())
    } })`)
patch('node_modules/libnpmdiff/lib/tarball.js', 'tar.c(tarCreateOptions(manifest), files).concat()',
  "require('node:stream/consumers').buffer(tar.c(tarCreateOptions(manifest), files))")
const diff = 'node_modules/libnpmdiff/lib/untar.js'
patch(diff, 'tar.list({', 'tar.listSync({ input: item,')
patch(diff, 'filter: (path, entry) => {', 'onEntry(entry) { const path = entry.path')
patch(diff, 'entry.concat()', 'Buffer.from(entry.bytes())')
patch(diff, /\.on\('error',[\s\S]*?\.end\(item\)/, '')
patch('node_modules/node-gyp/lib/install.js', 'tar.extract({\n                strip:',
  'input => tar.extract({ input,\n                strip:')
