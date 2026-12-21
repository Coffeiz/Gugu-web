import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { checkRelease } from './version.ts'

const [source, destination] = process.argv.slice(2)
if (!source || !destination) throw Error('需要指定安装包归档目录和发布目录')
const { version } = checkRelease('.')
const prefix = `gugu-desktop-${version}-`
const platforms = [
  { name: 'Windows', required: [prefix + 'win-x64.exe'] },
  { name: 'macOS', required: [prefix + 'mac-arm64.dmg', prefix + 'mac-arm64.zip'] },
]
const archives = readdirSync(source).filter(file => file.startsWith('desktop-electron-') && file.endsWith('.tar'))
if (archives.length !== platforms.length || archives.some(file => !/^desktop-electron-(Windows|macOS)-[A-Za-z0-9]+\.tar$/.test(file))) throw Error('需要 Windows 和 macOS 各一份安装包归档')

const directory = mkdtempSync(join(tmpdir(), 'gugu-release-'))
const assets = new Set<string>()
try {
  for (const { name, required } of platforms) {
    // 归档名记录运行器架构，安装包架构由 electron-builder 的构建目标决定。
    const archive = archives.find(file => file.startsWith(`desktop-electron-${name}-`))
    if (!archive) throw Error(`缺少 ${name} 安装包归档`)
    const path = join(source, archive)
    const entries = execFileSync('tar', ['-tf', path], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).split('\n')
    const allowed = new Set(required.flatMap(file => [file, file + '.blockmap']))
    const selected: string[] = []
    for (const entry of entries) {
      if (entry.startsWith('/') || entry.split('/').includes('..')) throw Error('安装包归档路径非法')
      const file = entry.replace(/^\.\//, '')
      if (file.includes('/') || !/^gugu-desktop-.*\.(exe|dmg|zip|blockmap)$/.test(file)) continue
      if (!allowed.has(file)) throw Error(`${name} 制品与当前产品版本或平台不匹配`)
      if (assets.has(file) || existsSync(join(destination, file))) throw Error('发布制品重复')
      assets.add(file)
      selected.push(entry)
    }
    if (required.some(file => !assets.has(file))) throw Error(`${name} 安装包不完整`)
    // 只解出顶层安装包，不展开体积较大的应用目录和调试文件。
    execFileSync('tar', ['-xf', path, '-C', directory, '--', ...selected])
  }
  for (const file of assets) {
    const stat = lstatSync(join(directory, file))
    if (!stat.isFile() || !stat.size) throw Error('发布制品必须为非空普通文件')
  }
  mkdirSync(destination, { recursive: true })
  for (const file of assets) copyFileSync(join(directory, file), join(destination, file), constants.COPYFILE_EXCL)
} finally {
  rmSync(directory, { recursive: true, force: true })
}
