import { cpSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))

// 保留工作区布局，Node 才能加载以源码导出的共享包。只收集生产依赖和清单声明的制品。
export function stageWeb(source, destination) {
  mkdirSync(destination)
  const seen = new Set()
  function copy(relative) {
    const target = join(destination, relative)
    mkdirSync(dirname(target), { recursive: true })
    cpSync(join(source, relative), target, { recursive: true, errorOnExist: true, force: false })
  }
  function add(directory) {
    if (seen.has(directory)) return
    seen.add(directory)
    const manifest = join(directory, 'package.json')
    const pkg = JSON.parse(readFileSync(join(source, manifest), 'utf8'))
    copy(manifest)
    // 安装时保留原始依赖图以校验锁文件，安装完成后再清除开发观测入口。
    if (pkg.name === '@gugu/loopscope') return
    if (!pkg.files?.length) throw new Error('请在包清单中声明发布文件 ' + pkg.name)
    for (const file of pkg.files) {
      if (file !== 'README.md') copy(join(directory, file))
    }
    for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.optionalDependencies } as Record<string,string>)) {
      if (name === '@microsoft/mxc-sdk' || name === 'node-pty')
        throw new Error(`Web Host 生产依赖禁止包含桌面组件 ${name}，来源为 ${pkg.name}`)
      if (version.startsWith('workspace:')) {
        if (!/^@gugu\/[a-z0-9-]+$/u.test(name)) throw new Error('未知工作区依赖 ' + name)
        add('packages/' + name.slice('@gugu/'.length))
      }
    }
  }
  for (const file of ['package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml', '.npmrc',
    'LICENSE', 'NOTICE', 'licenses/THIRD-PARTY-NOTICES.md', 'apps/web-host/THIRD_PARTY_NOTICES.md', 'apps/ui/dist'])
    copy(file)
  add('apps/web-host')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  if (process.argv.length !== 3) throw new Error('请指定全新的 Web 发布暂存目录')
  stageWeb(root, resolve(process.argv[2]))
}
