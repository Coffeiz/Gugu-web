import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { publishCliConnection, publishCliLanguage, registerMacCli } from '../src/main/cli-install.js'
import { cliTranslator } from '../../../packages/cli/src/locale.js'
import { renderHelp } from '../../../packages/cli/src/help.js'
import { createDesktopClient } from '../../../packages/cli/src/client/desktop.js'
import { desktopCliSettings, startDesktopCli } from '../src/main/desktop-cli.js'

const dev = { dev: true, packaged: false, smoke: false }

it('开发模式自动监听、生成令牌并发布只有当前用户可读的连接文件', async () => {
  const settings = desktopCliSettings(dev, {})!
  expect(settings).toMatchObject({ automatic: true, port: 0 })
  expect(settings.token).toMatch(/^[A-Za-z0-9_-]{32,}$/)
  expect(desktopCliSettings(dev, {})?.token).not.toBe(settings.token)
  const directory = await mkdtemp(join(tmpdir(), 'gugu-cli-test-'))
  const server = await startDesktopCli(settings.port, settings.token, new Map([
    ['projects:GET', async () => [{ id: 1 }]],
  ]))
  try {
    const path = await publishCliConnection(server, directory, settings.token)
    const { port } = JSON.parse(await readFile(path, 'utf8'))
    expect(port).toBeGreaterThan(0)
    // Windows 的 stat 不反映 ACL，文件权限位只在 POSIX 上有意义。
    if (process.platform !== 'win32') expect((await stat(path)).mode & 0o777).toBe(0o600)
    const url = 'http://127.0.0.1:' + port + '/api/v1/projects'
    expect((await fetch(url)).status).toBe(401)
    const response = await fetch(url, { headers: { Authorization: 'Bearer ' + settings.token } })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([{ id: 1 }])
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})

it('显式端口和令牌优先，smoke 即使有显式配置也不启动', () => {
  const token = randomBytes(32).toString('base64url')
  const env = { GUGU_DESKTOP_CLI_PORT: '0', GUGU_DESKTOP_CLI_TOKEN: token }
  expect(desktopCliSettings(dev, env)).toEqual({ automatic: false, port: 0, token })
  expect(desktopCliSettings({ ...dev, smoke: true }, env)).toBeNull()
  expect(desktopCliSettings({ ...dev, dev: false }, {})).toBeNull()
  expect(desktopCliSettings({ ...dev, dev: false, packaged: true }, {})).toMatchObject({ automatic: true, port: 0 })
})

it('拒绝非法端口或令牌', () => {
  const token = randomBytes(32).toString('base64url')
  for (const port of [-1, 1, 1023, 1024.5, 65536, NaN])
    expect(() => startDesktopCli(port, token, new Map())).toThrow('桌面 CLI 端口或令牌无效')
  for (const invalid of ['', 'short', token + '!'])
    expect(() => startDesktopCli(0, invalid, new Map())).toThrow('桌面 CLI 端口或令牌无效')
})

it.skipIf(process.platform === 'win32')('macOS CLI 在开发和打包入口之间切换，保留用户自定义脚本', async () => {
  const home = await mkdtemp(join(tmpdir(), 'gugu-cli-install-test-'))
  const resources = join(home, '模拟旧版', 'Resources')
  const connection = join(home, 'cli-connection.json')
  const runtime = { node: join(home, 'node'), entry: join(home, "含'引号", 'gugu.cjs') }
  const launcher = join(home, '.local', 'bin', 'gugu')
  try {
    await registerMacCli(home, resources, connection)
    const packaged = await readFile(launcher, 'utf8')
    await registerMacCli(home, join(home, '模拟开发资源'), connection, runtime)
    const development = await readFile(launcher, 'utf8')
    expect(development).toContain("exec '" + runtime.node + "' ")
    expect(development).toContain("含'\\''引号/gugu.cjs")
    expect((await stat(launcher)).mode & 0o777).toBe(0o755)
    const nextConnection = join(home, '另一个账号', 'cli-connection.json')
    await registerMacCli(home, resources, nextConnection, runtime)
    expect(await readFile(launcher, 'utf8')).toContain(nextConnection)
    await registerMacCli(home, resources, connection)
    expect(await readFile(launcher, 'utf8')).toBe(packaged)

    const custom = '#!/bin/sh\necho 自定义\n'
    await writeFile(launcher, custom)
    await registerMacCli(home, resources, connection, runtime)
    expect(await readFile(launcher, 'utf8')).toBe(custom)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

it('CLI 帮助与错误使用最新的桌面语言，退出后帮助仍可读取语言', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'gugu-cli-language-test-'))
  const connection = join(directory, 'cli-connection.json')
  const server = await startDesktopCli(0, randomBytes(32).toString('base64url'), new Map())
  try {
    expect(renderHelp(cliTranslator(connection, 'ja-JP'))).toContain('使い方')
    publishCliLanguage(directory, 'en')
    expect(renderHelp(cliTranslator(connection, 'ja-JP'), 'project', 'create')).toContain('Example project')
    publishCliLanguage(directory, 'zh')
    expect(renderHelp(cliTranslator(connection, 'en-US'))).toContain('咕咕 Desktop 命令行')
    publishCliLanguage(directory, 'ja')
    expect(renderHelp(cliTranslator(connection, 'en-US'), 'project')).toContain('プロジェクトのコマンド')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('测试监听地址缺失')
    const send = createDesktopClient(String(address.port), randomBytes(32).toString('base64url'), cliTranslator(connection))
    expect(await send('projects')).toEqual({
      version: 1, ok: false, data: null,
      error: { code: 'unauthorized', message: 'デスクトップへのリクエストが HTTP 401 を返しました。' },
    })
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await rm(directory, { recursive: true, force: true })
  }
})
