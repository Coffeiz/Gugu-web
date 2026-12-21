import { lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Server } from 'node:http'

const shellQuote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'"

/** 语言偏好单独保留，让应用退出后的 CLI 帮助仍能读取。 */
export function publishCliLanguage(directory: string, language: 'zh' | 'en' | 'ja'): void {
  const staging = mkdtempSync(join(directory, '.cli-language-'))
  try {
    const staged = join(staging, 'language')
    writeFileSync(staged, language + '\n', { mode: 0o600 })
    renameSync(staged, join(directory, 'cli-language'))
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

export async function publishCliConnection(server: Server, directory: string, token: string) {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('无可用的 CLI 端口')
  const staging = await mkdtemp(join(directory, '.cli-'))
  const destination = join(directory, 'cli-connection.json')
  try {
    await writeFile(join(staging, 'connection.json'), JSON.stringify({
      port: address.port, token, pid: process.pid,
    }), { mode: 0o600 })
    await rename(join(staging, 'connection.json'), destination)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  return destination
}

export async function registerMacCli(home: string, resources: string, connectionFile: string,
  dev?: { node: string; entry: string }) {
  const directory = join(home, '.local', 'bin')
  await mkdir(directory, { recursive: true })
  const destination = join(directory, 'gugu')
  const connection = 'export GUGU_DESKTOP_CLI_CONNECTION=' + shellQuote(connectionFile)
  const devMarker = '# gugu-desktop-dev'
  const script = [
    '#!/bin/sh',
    ...(dev ? [devMarker] : []),
    'unset NODE_OPTIONS NODE_PATH',
    connection,
    'exec ' + shellQuote(dev?.node ?? join(resources, 'core-sidecar', 'node')) + ' ' +
      shellQuote(dev?.entry ?? join(resources, 'app.asar.unpacked', 'dist', 'cli', 'gugu.cjs')) + ' "$@"',
    '',
  ].join('\n')
  try {
    await writeFile(destination, script, { mode: 0o755, flag: 'wx' })
    return
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }

  // 只切换本应用生成的入口，保留用户自己的脚本与符号链接。
  const file = await lstat(destination)
  if (!file.isFile() || file.size > 4096) return
  const existing = await readFile(destination, 'utf8')
  const quoted = "'(?:[^'\\n]|'\\\\'')*'"
  const managedDev = new RegExp(`^#!/bin/sh\\n# gugu-desktop-dev\\nunset NODE_OPTIONS NODE_PATH\\nexport GUGU_DESKTOP_CLI_CONNECTION=${quoted}\\nexec ${quoted} ${quoted} "\\$@"\\n$`).test(existing)
  const managedPackaged = new RegExp(`^#!/bin/sh\\nunset NODE_OPTIONS NODE_PATH\\nexport GUGU_DESKTOP_CLI_CONNECTION=${quoted}\\nexec '[^\\n]+/core-sidecar/node' '[^\\n]+/app\\.asar\\.unpacked/dist/cli/gugu\\.cjs' "\\$@"\\n$`).test(existing)
  if (existing === script || !(managedDev || (dev && managedPackaged))) return

  const staging = await mkdtemp(join(directory, '.gugu-'))
  try {
    const staged = join(staging, 'gugu')
    await writeFile(staged, script, { mode: 0o755 })
    await rename(staged, destination)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
