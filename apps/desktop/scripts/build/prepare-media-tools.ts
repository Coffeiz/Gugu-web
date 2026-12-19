import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync } from 'node:fs'
import { chmod, copyFile, mkdir, rename, rm, rmdir, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const version = '8.0.1'
const directoryName = `ffmpeg-${version}-essentials_build`
const url = `https://github.com/GyanD/codexffmpeg/releases/download/${version}/${directoryName}.zip`
const sha256 = 'e2aaeaa0fdbc397d4794828086424d4aaa2102cef1fb6874f6ffd29c0b88b673'

async function verified(path: string, expected: string) {
  const hash = createHash('sha256')
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    return hash.digest('hex') === expected
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function pinnedArchive(archive: string, temporary: string, url: string, sha256: string) {
  if (await verified(archive, sha256)) return
  execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl',
    ['--fail', '--location', '--proto', '=https', '--proto-redir', '=https',
      '--max-time', '180', '--silent', '--show-error', '--output', temporary, url], { stdio: 'inherit' })
  if (!await verified(temporary, sha256)) throw new Error('媒体工具下载包 SHA-256 校验失败')
  await rename(temporary, archive)
}

export async function prepareWindowsMediaTools(desktop: string, arch: string) {
  if (process.platform !== 'win32' || arch !== 'x64') return
  const cache = join(desktop, '.tools', 'media-tools-cache')
  const archive = join(cache, `${directoryName}.zip`)
  const stage = join(cache, randomUUID())
  const destination = join(desktop, 'resources', 'media-tools', 'win32', arch)
  await mkdir(stage, { recursive: true })
  try {
    await pinnedArchive(archive, join(stage, 'download.zip'), url, sha256)
    const files = ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'LICENSE', 'README.txt']
    execFileSync('tar.exe', ['-xf', archive, '-C', stage, ...files.map(file => `${directoryName}/${file}`)])
    const extracted = join(stage, directoryName)
    const build = execFileSync(join(extracted, 'bin', 'ffmpeg.exe'), ['-hide_banner', '-buildconf'], { encoding: 'utf8' })
    await mkdir(destination, { recursive: true })
    await Promise.all([
      copyFile(join(extracted, 'bin', 'ffmpeg.exe'), join(destination, 'ffmpeg.exe')),
      copyFile(join(extracted, 'bin', 'ffprobe.exe'), join(destination, 'ffprobe.exe')),
      copyFile(join(extracted, 'LICENSE'), join(destination, 'LICENSE')),
      copyFile(join(extracted, 'README.txt'), join(destination, 'README.txt')),
      writeFile(join(destination, 'SOURCE.txt'), [
        `FFmpeg ${version} (Gyan essentials, GPL)`, url, `SHA-256: ${sha256}`,
        `https://ffmpeg.org/releases/ffmpeg-${version}.tar.xz`,
        `https://github.com/GyanD/codexffmpeg/releases/tag/${version}`, '', build,
      ].join('\n')),
    ])
  } finally {
    // 仅删除本函数创建的暂存目录内的固定文件。
    const extracted = join(stage, directoryName)
    for (const file of ['bin/ffmpeg.exe', 'bin/ffprobe.exe', 'LICENSE', 'README.txt'])
      await rm(join(extracted, file), { force: true })
    await rm(join(stage, 'download.zip'), { force: true })
    for (const path of [join(extracted, 'bin'), extracted, stage])
      await rmdir(path).catch(error => { if (error.code !== 'ENOENT') throw error })
  }
}

async function buildMediaTools(desktop: string, arch: string) {
  const windows = process.platform === 'win32'
  const suffix = windows ? '.exe' : ''
  if (windows && arch !== 'x64') throw new Error('Windows 媒体工具仅支持 x64')
  if (!windows && (arch !== 'arm64' || process.arch !== 'arm64'))
    throw new Error('macOS 媒体工具仅支持 Apple Silicon 和 arm64 Node.js')
  const x264 = '31e19f92f00c7003fa115047ce50978bc98c3a0d'
  const sources = [
    { name: `ffmpeg-${version}.tar.xz`, url: `https://ffmpeg.org/releases/ffmpeg-${version}.tar.xz`,
      sha256: '05ee0b03119b45c0bdb4df654b96802e909e0a752f72e4fe3794f487229e5a41' },
    { name: `x264-${x264}.tar.gz`, url: `https://codeload.github.com/mirror/x264/tar.gz/${x264}`,
      sha256: 'd053c9d86988d6bc78237ca5205865c5ddf99c98ef4cd9927eec8f6d388f6dd9' },
  ]
  const cache = join(desktop, '.tools', 'media-tools-cache')
  const stage = join(cache, randomUUID())
  const destination = join(desktop, 'resources', 'media-tools', process.platform, arch)
  const key = createHash('sha256').update(readFileSync(new URL(import.meta.url))).update(arch).digest('hex')
  const marker = join(destination, 'SOURCE.txt')
  const files: Array<[string, string]> = [
    ['ffmpeg/ffmpeg' + suffix, 'ffmpeg' + suffix], ['ffmpeg/ffprobe' + suffix, 'ffprobe' + suffix],
    ['ffmpeg/COPYING.GPLv2', 'LICENSE'], ['x264/COPYING', 'LICENSE-x264'],
  ]
  if (existsSync(marker) && readFileSync(marker, 'utf8').startsWith(key + '\n') &&
    [...files.map(([, name]) => name), ...sources.map(source => source.name), 'build-source.ts']
      .every(name => existsSync(join(destination, name)))) return

  await mkdir(stage, { recursive: true })
  try {
    const prefix = join(stage, 'prefix')
    const jobs = String(Math.min(8, availableParallelism()))
    const run = (cwd: string, command: string, args: string[], env = process.env) =>
      execFileSync(command, args, { cwd, env, stdio: 'inherit' })
    for (const [i, source] of sources.entries()) {
      const directory = join(stage, i === 0 ? 'ffmpeg' : 'x264')
      const archive = join(cache, source.name)
      await pinnedArchive(archive, join(stage, source.name), source.url, source.sha256)
      await mkdir(directory)
      run(directory, 'tar', ['-xf', archive, '--strip-components', '1'])
    }
    // 保留容器内的解码器，输出仅需 IM 使用的 WAV、H.264/AAC 和 TIFF 转 PNG。
    const flags = [
      '--disable-autodetect', '--disable-doc', '--disable-debug', '--disable-ffplay', '--enable-small',
      '--disable-network', '--disable-devices', '--disable-protocols', '--enable-protocol=file,pipe',
      '--disable-encoders', '--enable-encoder=libx264,aac,pcm_s16le,png',
      '--disable-muxers', '--enable-muxer=mp4,wav,image2pipe',
      '--disable-demuxers', '--enable-demuxer=mov,matroska,avi,asf,flv,mpegps,mpegts,wav,ogg,flac,mp3,aac,amr,image_tiff_pipe',
      '--disable-filters', '--enable-filter=scale,format,aformat,aresample,transpose,hflip,vflip,rotate,null,anull,crop',
      '--enable-zlib', '--enable-gpl', '--enable-libx264', '--pkg-config-flags=--static',
    ]
    const ffmpegDir = join(stage, 'ffmpeg')
    if (windows) {
      const bash = join(process.env.GUGU_MSYS2_ROOT || 'C:\\msys64', 'usr', 'bin', 'bash.exe')
      if (!existsSync(bash)) throw new Error('构建 Windows 媒体工具需要 MSYS2 UCRT64，请设置 GUGU_MSYS2_ROOT')
      run(stage, bash, ['-lc', `
        set -eu
        prefix="$PWD/prefix"
        cd x264
        ./configure --prefix="$prefix" --enable-static --disable-cli --disable-opencl --disable-asm
        make -j "$JOBS" install
        cd ../ffmpeg
        export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"
        ./configure --cc=gcc --extra-ldflags=-static --disable-x86asm "$@"
        make -j "$JOBS" ffmpeg.exe ffprobe.exe
      `, 'build', ...flags], { ...process.env, MSYSTEM: 'UCRT64', CHERE_INVOKING: '1', JOBS: jobs })
    } else {
      const env = { ...process.env, CC: 'clang', MACOSX_DEPLOYMENT_TARGET: '13.5',
        PKG_CONFIG_LIBDIR: join(prefix, 'lib', 'pkgconfig'), PKG_CONFIG_PATH: '' }
      const archFlags = ['--extra-cflags=-arch arm64', '--extra-ldflags=-arch arm64']
      const x264Dir = join(stage, 'x264')
      run(x264Dir, './configure', [`--prefix=${prefix}`, '--host=arm64-apple-darwin', ...archFlags,
        '--enable-static', '--disable-cli', '--disable-opencl', '--disable-asm'], env)
      run(x264Dir, 'make', ['-j', jobs, 'install'], env)
      run(ffmpegDir, './configure', ['--cc=clang', '--arch=aarch64', ...archFlags, ...flags], env)
      run(ffmpegDir, 'make', ['-j', jobs, 'ffmpeg', 'ffprobe'], env)
    }
    const configuration = execFileSync(join(ffmpegDir, 'ffmpeg' + suffix), ['-hide_banner', '-buildconf'], { encoding: 'utf8' })
    execFileSync(join(ffmpegDir, 'ffprobe' + suffix), ['-version'], { stdio: 'ignore' })
    await mkdir(destination, { recursive: true })
    await rm(marker, { force: true })
    for (const [from, to] of files) await copyFile(join(stage, from), join(destination, to))
    if (!windows) for (const binary of ['ffmpeg', 'ffprobe']) await chmod(join(destination, binary), 0o755)
    for (const source of sources) await copyFile(join(cache, source.name), join(destination, source.name))
    await copyFile(new URL(import.meta.url), join(destination, 'build-source.ts'))
    await writeFile(marker, [key, `FFmpeg ${version} / x264 ${x264} (GPL)`,
      ...sources.flatMap(source => [source.url, `SHA-256: ${source.sha256}`]), '', configuration].join('\n'))
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

export async function prepareDesktopMediaTools(desktop: string, arch: string) {
  if (process.platform === 'darwin' || process.platform === 'win32') await buildMediaTools(desktop, arch)
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
  await (process.platform === 'win32' ? prepareWindowsMediaTools : prepareDesktopMediaTools)(resolve(import.meta.dirname, '../..'), process.arch)
