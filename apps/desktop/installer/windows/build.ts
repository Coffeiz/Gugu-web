import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

type PackageRequire = NodeRequire

export async function configureWindowsInstaller(input: {
  stage: string
  feed?: string
  options: string[]
  seaConfig: Record<string, any>
  packageRequire: PackageRequire
  prepackaged?: string
}) {
  const { stage, feed, options, seaConfig, packageRequire, prepackaged } = input
  seaConfig.asarUnpack = seaConfig.asarUnpack.filter((path: string) => path !== 'dist/cli/gugu.cjs')
  const desktopRoot = resolve(stage, '..', '..')
  const windowsConfig = { ...seaConfig.win, icon: join(desktopRoot, 'assets/icon.ico') }
  seaConfig.win = windowsConfig
  let builtWindowsInstaller = false
  if (!options.includes('--dir')) {
    const arch = options.includes('--arm64') ? 'arm64' : 'x64'
    if (options.includes('--x64') && options.includes('--arm64')) throw new Error('Windows 安装器每次只构建一种架构')
    const { build, createTargets, Platform } = packageRequire('electron-builder')
    const templates = resolve(packageRequire.resolve('app-builder-lib'), '../../templates/nsis')
    const section = readFileSync(join(templates, 'installSection.nsh'), 'utf8')
    const marker = '!insertmacro installApplicationFiles'
    const uninstall = '!insertmacro uninstallOldVersion SHELL_CONTEXT\n!insertmacro handleUninstallResult SHELL_CONTEXT'
    const normalizedSection = section.replaceAll('\r\n', '\n')
    if (section.split(marker).length !== 2) throw new Error('NSIS 安装文件入口已变化')
    if (normalizedSection.split(uninstall).length !== 2) throw new Error('NSIS 升级入口已变化')
    writeFileSync(join(stage, 'installSection.nsh'), `\uFEFF!cd "${templates}"\n` +
      normalizedSection.replace(uninstall, '!insertmacro GuguUpgradeExistingInstall')
        .replace(marker, `SetDetailsPrint textonly\nSetOverwrite on\n${marker}`))
    const include = join(stage, 'gugu-progress.nsh')
    writeFileSync(include, `\uFEFF!define GUGU_INSTALL_SECTION_DIR "${stage}"\n!include "${resolve(seaConfig.nsis.include)}"\n`)
    seaConfig.nsis.include = include
    let packedDirectory = prepackaged
    seaConfig.directories.app = stage
    if (feed) {
      seaConfig.publish = { provider: 'generic', url: feed.replace(/\/+$/, '') + `/stable/win32-${arch}/` }
      seaConfig.directories.output = `release/win32-${arch}`
      seaConfig.forceCodeSigning = true
      seaConfig.win.signExecutable = true
      seaConfig.win.publisherName = process.env.GUGU_DESKTOP_WIN_PUBLISHER
    }
    // 只跳过构建期归档压缩。全局 store 会连带关闭 NSIS 自身的压缩。
    const previousLevel = process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL
    process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL = '0'
    await build({
      prepackaged,
      targets: createTargets([Platform.WINDOWS], 'nsis', arch),
      config: {
        // electron-builder 会自动加载仓库配置，这里只传安装器专用覆盖项。
        electronVersion: JSON.parse(readFileSync(join(desktopRoot, 'package.json'), 'utf8')).devDependencies.electron,
        asarUnpack: seaConfig.asarUnpack,
        directories: seaConfig.directories,
        // 资源列表由仓库配置加载，重复传入会并发复制到同一路径。
        win: {
          icon: windowsConfig.icon,
          ...(feed ? { signExecutable: true, publisherName: windowsConfig.publisherName } : {}),
        },
        nsis: { include, ...(feed ? { useZip: false, differentialPackage: true } : {}) },
        ...(feed ? { publish: seaConfig.publish, forceCodeSigning: true } : {}),
        afterPack: ({ appOutDir, packager }: {
          appOutDir: string
          packager: { appInfo: { productFilename: string } }
        }) => {
          const appExecutable = join(appOutDir, `${packager.appInfo.productFilename}.exe`)
          const appBuilderRequire = createRequire(packageRequire.resolve('app-builder-lib'))
          const { Data, NtExecutable, NtExecutableResource, Resource } = appBuilderRequire('resedit')
          const executable = NtExecutable.from(readFileSync(appExecutable))
          const resources = NtExecutableResource.from(executable)
          const iconGroup = Resource.IconGroupEntry.fromEntries(resources.entries)
            .find((entry: { id: number }) => entry.id === 1)
          if (!iconGroup) throw new Error('Windows 应用 EXE 缺少主图标资源')
          const icon = Data.IconFile.from(readFileSync(windowsConfig.icon))
          Resource.IconGroupEntry.replaceIconsForResource(resources.entries, 1, iconGroup.lang,
            icon.icons.map((item: { data: Uint8Array }) => item.data))
          resources.outputResource(executable)
          writeFileSync(appExecutable, Buffer.from(executable.generate()))
          const packedManifest = join(appOutDir, 'resources/core-sidecar/manifest.json')
          const builtManifest = join(desktopRoot, 'resources/core-sidecar-sea/manifest.json')
          if (!readFileSync(packedManifest).equals(readFileSync(builtManifest)))
            throw new Error('Windows 安装包的 Core 与本次构建不一致')
          if (arch === 'x64') {
            for (const file of ['ffmpeg.exe', 'ffprobe.exe', 'LICENSE', 'LICENSE-x264', 'build-source.ts', 'SOURCE.txt']) {
              const packed = readFileSync(join(appOutDir, 'resources', 'media-tools', file))
              if (!packed.equals(readFileSync(join(desktopRoot, 'resources', 'media-tools', 'win32', arch, file))))
                throw new Error('Windows 安装包的媒体工具与本次构建不一致')
            }
          }
          packedDirectory = appOutDir
        },
      },
      publish: 'never',
      effectiveOptionComputed: ([defines, commands]: [Record<string, string | null>, Record<string, string>]) => {
        if (!packedDirectory) throw new Error('Windows 安装器缺少已打包的应用目录')
        // 普通构建的 ZIP 和签名更新构建的 7z 都只用于构建期，安装时直接逐文件写入目标目录。
        defines.APP_BUILD_DIR = packedDirectory
        for (const key of ['APP_64', 'APP_ARM64', 'APP_32']) delete defines[key]
        // 禁止 /SOLID，避免 NSIS 先解压到临时文件再复制到安装目录。
        commands.SetCompressor = 'zlib'
        return false
      },
    }).finally(() => {
      if (previousLevel === undefined) delete process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL
      else process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL = previousLevel
    })
    builtWindowsInstaller = true
  }
  const config = join(stage, 'sea-builder.json')
  writeFileSync(config, JSON.stringify(seaConfig))
  return { config, builtWindowsInstaller }
}
