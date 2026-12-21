import { cpSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join } from 'node:path'

/** SDK 仅进入桌面制品。按实际依赖解析锁定版本，不依赖 pnpm 的磁盘布局。 */
export function prepareDesktopMxc(host: string) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return
  const sdk = createRequire(import.meta.url).resolve('@microsoft/mxc-sdk/package.json')
  const requireSdk = createRequire(sdk)
  const koffi = requireSdk.resolve('koffi')
  const pty = requireSdk.resolve('node-pty/package.json')
  const native = `@koromix/koffi-${process.platform}-${process.arch}`
  const destination = join(host, 'node_modules/@microsoft/mxc-sdk')
  const dependencies = join(destination, 'node_modules')
  // 桌面终端和 SDK 共用同一份 node-pty，其他依赖放在各自私有目录。
  const ptyDestination = join(host, 'node_modules/node-pty')
  for (const [source, target] of [
    [sdk, destination],
    [pty, ptyDestination],
    [createRequire(pty).resolve('node-addon-api/package.json'), join(ptyDestination, 'node_modules/node-addon-api')],
    [koffi, join(dependencies, 'koffi')],
    [requireSdk.resolve('semver/package.json'), join(dependencies, 'semver')],
    [createRequire(koffi).resolve(native + '/package.json'), join(dependencies, native)],
  ] as const) {
    mkdirSync(dirname(target), { recursive: true })
    cpSync(dirname(source), target, {
      recursive: true, dereference: true, filter: path => basename(path) !== 'node_modules',
    })
  }
}
