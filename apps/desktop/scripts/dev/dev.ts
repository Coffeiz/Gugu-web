import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, watch } from 'node:fs'
import { request } from 'node:http'
import { once } from 'node:events'
import { homedir, hostname, tmpdir } from 'node:os'
import { execFileSync, spawn } from 'node:child_process'
import { createConnection, createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { prepareDesktopPty } from './prepare-pty.ts'
import { resolveOrigins } from '../origins.ts'

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const ui = resolve(desktop, '../ui')
const viteCli = resolve(ui, 'node_modules/vite/bin/vite.js')
const electronCli = resolve(desktop, 'node_modules/electron/cli.js')
const root = resolve(desktop, '../..')
const tsc = resolve(desktop, 'node_modules/typescript/bin/tsc')
const desktopBuild = [resolve(desktop, 'scripts/build/build.ts'), '--dev-cli']
const compiledPackages = ['updater', 'log', 'loopscope', 'charts', 'scheduler', 'sandbox', 'database', 'email', 'auth', 'fs', 'search', 'core', 'gateway']
const hostOutputs = [
  resolve(desktop, 'dist/main/index.cjs'),
  resolve(desktop, 'dist/preload/index.cjs'),
]
const agentOutput = resolve(desktop, '.tools/agent/runtime.mjs')

if (!existsSync(viteCli) || !existsSync(electronCli) || !existsSync(tsc))
  throw new Error('桌面开发依赖未安装')

function checkExitingDesktopInstance() {
  if (process.platform !== 'darwin') return
  let lock
  try {
    lock = readlinkSync(resolve(homedir(), 'Library/Application Support/com.gugu.desktop.preview/SingletonLock'))
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EINVAL') return
    throw error
  }
  const prefix = hostname() + '-'
  if (!lock.startsWith(prefix)) return
  const pid = lock.slice(prefix.length)
  if (!/^[1-9]\d*$/u.test(pid)) return
  let state
  try {
    state = execFileSync('/bin/ps', ['-p', pid, '-o', 'state='], { encoding: 'utf8' }).trim()
  } catch (error) {
    if (error.status === 1) return
    throw error
  }
  // Chromium 等待旧实例处理单实例请求时，退出中的进程可能一直不响应。
  if (state.includes('E')) {
    console.error('旧桌面实例仍在退出并占用数据目录（PID ' + pid + '）。请等进程退出后重试，若持续卡住请重启 macOS。')
    process.exit(1)
  }
}

checkExitingDesktopInstance()
prepareDesktopPty(resolve(root, 'packages/core/package.json'))

const coreSea = process.argv.includes('--core-sea')
if (coreSea && (process.platform !== 'win32' || !existsSync(resolve(desktop, 'resources/core-sidecar-sea/manifest.json'))))
  throw new Error('SEA 开发测试需要 Windows 制品，请先运行 pnpm run prepare:sidecar --sea')

const preferredPort = 5176
const lastPort = 5190

async function findAvailablePort() {
  for (let candidate = preferredPort; candidate <= lastPort; candidate += 1) {
    const server = createServer()
    try {
      await new Promise<void>((resolvePromise, reject) => {
        server.once('error', reject)
        server.listen(candidate, '127.0.0.1', resolvePromise)
      })
      await new Promise<void>((resolvePromise, reject) => {
        server.close((error) => error ? reject(error) : resolvePromise())
      })
      return candidate
    } catch (error) {
      if (server.listening) server.close()
      // Windows 上已绑定或保留的端口也可能返回 EACCES。
      const unavailable = error?.code === 'EADDRINUSE' ||
        (process.platform === 'win32' && error?.code === 'EACCES' && error.syscall === 'listen')
      if (!unavailable) throw error
    }
  }
  throw new Error(`桌面开发端口 ${preferredPort}-${lastPort} 均无法监听，请检查端口占用或系统保留范围`)
}

const port = await findAvailablePort()
const previewPath = '/desktop.html?desktopPreview=1'
const devUrl = `http://127.0.0.1:${port}${previewPath}`
const bridgeDirectory = mkdtempSync(resolve(tmpdir(), 'gugu-'))
const bridge = {
  GUGU_DESKTOP_PREVIEW_SOCKET: process.platform === 'win32'
    ? String.raw`\\.\pipe\gugu-${randomBytes(16).toString('hex')}`
    : resolve(bridgeDirectory, 'agent.sock'),
  GUGU_DESKTOP_PREVIEW_SECRET: randomBytes(32).toString('hex'),
}
process.once('exit', () => rmSync(bridgeDirectory, { recursive: true, force: true }))
const viteArgs = [viteCli, '--config', 'vite.desktop.config.ts', '--host', '127.0.0.1', '--port', String(port), '--strictPort']
if (process.argv.includes('--open')) viteArgs.push('--open', previewPath)
let vite
let electron
let runningHostFingerprint
let runningAgentFingerprint
let stopping = false
let restarting = false
let builder
let timer
let rebuilding = false
let pending = 0
const watchers = []

async function waitForVite() {
  const startupTimeoutMs = 60_000
  const deadline = Date.now() + startupTimeoutMs
  let lastStatus
  while (!stopping && Date.now() < deadline) {
    if (vite.exitCode !== null || vite.signalCode !== null) throw new Error('Vite 开发服务器提前退出')
    try {
      const response = await fetch(devUrl, {
        signal: AbortSignal.timeout(Math.max(1, Math.min(5_000, deadline - Date.now()))),
      })
      lastStatus = response.status
      await response.body?.cancel()
      if (response.ok) return
    } catch { /* Vite 正在启动 */ }
    await new Promise<void>((resolvePromise) => setTimeout(resolvePromise, 200))
  }
  if (!stopping) {
    const status = lastStatus === undefined ? '' : `，最近一次响应为 HTTP ${lastStatus}`
    throw new Error(`等待 Vite 开发服务器超时（${startupTimeoutMs / 1000} 秒，${devUrl}${status}）`)
  }
}

async function waitForDesktopPreview() {
  const deadline = Date.now() + 110_000
  while (!stopping && Date.now() < deadline) {
    const ready = await new Promise(resolveReady => {
      const socket = createConnection(bridge.GUGU_DESKTOP_PREVIEW_SOCKET)
      socket.once('connect', () => { socket.destroy(); resolveReady(true) })
      socket.once('error', () => resolveReady(false))
    })
    if (ready) return
    await new Promise(resolveDelay => setTimeout(resolveDelay, 200))
  }
  if (!stopping) throw new Error('等待桌面预览连接超时')
}

function stop(code = 0) {
  if (stopping) return
  stopping = true
  clearTimeout(timer)
  for (const watcher of watchers) watcher.close()
  builder?.kill('SIGTERM')
  if (electron && electron.exitCode === null) electron.kill('SIGTERM')
  if (vite?.exitCode === null) vite.kill('SIGTERM')
  process.exitCode = code
}

process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())

const LOOPSCOPE_ENDPOINT_DEFAULT = 'http://127.0.0.1:4320'
const LOOPSCOPE_ENABLED_PATTERN = /^(1|true|yes|on)$/i

/**
 * 桌面开发默认启用采集，让稍后启动的本地 Collector 也能接收新 Run。
 * 显式设置 LOOPSCOPE_ENABLED 时以用户为准。
 */
async function resolveLoopScopeEnv() {
  const endpoint = process.env.LOOPSCOPE_ENDPOINT?.trim() || LOOPSCOPE_ENDPOINT_DEFAULT
  const explicit = process.env.LOOPSCOPE_ENABLED?.trim()
  if (explicit !== undefined) return LOOPSCOPE_ENABLED_PATTERN.test(explicit) ? { endpoint } : undefined
  return { endpoint }
}

/** 读取可选的 apps/desktop/.env.local；命令行显式传入的环境变量优先级更高。 */
function loadDesktopEnvLocal() {
  const envPath = resolve(desktop, '.env.local')
  if (!existsSync(envPath)) return
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/u)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const sep = line.indexOf('=')
    if (sep <= 0) continue
    const key = line.slice(0, sep).trim()
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/u.test(key) || process.env[key]?.trim()) continue
    let value = line.slice(sep + 1).trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    if (value) process.env[key] = value
  }
}

loadDesktopEnvLocal()
const loopScope = await resolveLoopScopeEnv()
// 开发环境连接本机 Web Host。地址优先级：命令行 env > apps/desktop/.env.local > origins.json 的 development 段。
// 构建同样读这两个变量，所以要在启动构建前写入。
const developmentOrigins = resolveOrigins('development')
if (!process.env.GUGU_CLOUD_ORIGIN?.trim()) process.env.GUGU_CLOUD_ORIGIN = developmentOrigins.cloud
if (!process.env.GUGU_RELEASE_API_ORIGIN?.trim()) process.env.GUGU_RELEASE_API_ORIGIN = developmentOrigins.release
const electronEnv: NodeJS.ProcessEnv = { ...process.env, ...bridge, GUGU_DESKTOP_DEV_URL: devUrl, GUGU_DESKTOP_DEV_NODE: process.execPath,
  GUGU_DESKTOP_DEV_CORE_SEA: coreSea ? '1' : undefined }
if (loopScope) {
  electronEnv.LOOPSCOPE_ENABLED = 'true'
  electronEnv.LOOPSCOPE_ENDPOINT = loopScope.endpoint
}
// Node 的代理 CA 参数只用于包管理器下载。
electronEnv.NODE_OPTIONS = electronEnv.NODE_OPTIONS?.replace(/(?:^|\s)--use-bundled-ca(?=\s|$)/g, '').trim()

function launchElectron() {
  runningHostFingerprint = hostFingerprint()
  runningAgentFingerprint = agentFingerprint()
  electron = spawn(process.execPath, [electronCli, '.'], { cwd: desktop, stdio: 'inherit', env: electronEnv })
  electron.on('error', error => { console.error(error.message); stop(1) })
  electron.on('exit', code => {
    if (restarting || stopping) return
    if (code === 42) launchElectron()
    else stop(code ?? 0)
  })
}

async function runBuild(args) {
  const attempts = process.platform === 'win32' && args[0] === tsc ? 3 : 1
  for (let attempt = 1; attempt <= attempts; attempt++) {
    if (stopping) return
    const child = builder = spawn(process.execPath, args, { cwd: desktop, stdio: ['inherit', 'pipe', 'pipe'] })
    let output = ''
    for (const [stream, destination] of [[child.stdout, process.stdout], [child.stderr, process.stderr]] as const) {
      stream.on('data', chunk => {
        destination.write(chunk)
        output += chunk.toString()
      })
    }
    const [code] = await once(child, 'close').finally(() => { builder = undefined })
    if (code === 0 || stopping) return
    const diagnostics = output.split(/\r?\n/).filter(line => /error TS\d+:/.test(line))
    const busy = diagnostics.length > 0 && diagnostics.every(line => /error TS5033:.*\bEBUSY\b/.test(line))
    if (!busy || attempt === attempts) throw new Error('桌面构建失败')
    console.warn('Windows 暂时锁定了编译输出，稍后重试')
    await new Promise(resolveRetry => setTimeout(resolveRetry, attempt * 500))
  }
}

async function buildWorkspace() {
  for (const name of compiledPackages) {
    const project = resolve(root, 'packages', name)
    await runBuild([tsc, '-p', project, '--incremental', '--noEmitOnError',
      '--tsBuildInfoFile', resolve(project, 'dist/.desktop-dev.tsbuildinfo')])
  }
  await runBuild([resolve(root, 'packages/core/scripts/build-skills.ts')])
}

function hostFingerprint() {
  const hash = createHash('sha256')
  for (const path of hostOutputs) hash.update(readFileSync(path))
  return hash.digest('hex')
}

// 开发模式下 Agent 模块由独立 Core 进程加载，无需退出 Electron 和销毁预览连接。
function agentFingerprint() {
  return createHash('sha256').update(readFileSync(agentOutput)).digest('hex')
}

function reloadRuntime(target) {
  return new Promise<void>((resolveReload, reject) => {
    const req = request({
      socketPath: bridge.GUGU_DESKTOP_PREVIEW_SOCKET,
      path: `/__desktop-preview/reload${target === 'core' ? '-core' : ''}`,
      method: 'POST',
      headers: { Authorization: bridge.GUGU_DESKTOP_PREVIEW_SECRET, 'Content-Type': 'application/json' },
    }, res => {
      if (res.statusCode === (target === 'core' ? 204 : 202)) {
        res.resume()
        resolveReload()
        return
      }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => { body = (body + chunk).slice(0, 256) })
      res.once('error', reject)
      res.once('end', () => {
        let code
        try { code = JSON.parse(body)?.code } catch { /* 旧版宿主可能返回空响应。 */ }
        const reason = typeof code === 'string' && /^[a-z_]{1,64}$/u.test(code) ? `（${code}）` : ''
        reject(new Error(`桌面进程未能重载运行时${reason}`))
      })
    })
    req.once('error', reject)
    req.end()
  })
}

async function restartElectron() {
  await waitForVite()
  if (stopping) return
  restarting = true
  try {
    await reloadRuntime('electron')
    if (electron.exitCode === null && electron.signalCode === null)
      await once(electron, 'exit', { signal: AbortSignal.timeout(30_000) })
    if (stopping) return
    await waitForVite()
    if (stopping) return
    launchElectron()
    restarting = false
    await waitForDesktopPreview()
    if (!stopping) console.log('Electron 已自动重载')
  } finally { restarting = false }
}

async function rebuild() {
  if (stopping || rebuilding || !pending) return
  rebuilding = true
  try {
    const level = pending
    pending = 0
    console.log(level === 2 ? '检测到共享包改动，正在重建桌面 Core' : '检测到宿主改动，正在重建 Electron')
    try {
      if (level === 2) await buildWorkspace()
      await runBuild(desktopBuild)
    }
    catch (error) {
      if (!stopping) console.error(error.message + '，保留当前桌面进程，等待下次修改')
      return
    }
    if (stopping) return
    const nextAgent = agentFingerprint()
    const restartCore = level === 2 || runningAgentFingerprint !== nextAgent
    const restartHost = runningHostFingerprint !== hostFingerprint() || (coreSea && restartCore)
    if (restartHost || restartCore) console.log('桌面构建完成，等待运行中的任务结束后重载')
    if (restartHost) await restartElectron()
    else if (restartCore) {
      await reloadRuntime('core')
      runningAgentFingerprint = nextAgent
      console.log('桌面 Core 已自动重载')
    }
  } catch (error) {
    if (!stopping) console.error('桌面重载失败：' + error.message)
    if (electron.exitCode !== null || electron.signalCode !== null) stop(1)
  } finally {
    rebuilding = false
    if (pending && !stopping) scheduleBuild(pending)
  }
}

function scheduleBuild(level) {
  pending = Math.max(pending, level)
  clearTimeout(timer)
  timer = setTimeout(() => void rebuild(), 300)
}

const sourceExtension = /\.(?:[cm]?[jt]s|json|md|sql|rs|toml|cpp|h)$/u

function sourceFingerprint(directory) {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(file => file.isFile() && sourceExtension.test(file.name))
    .map(file => resolve(file.parentPath, file.name))
    .sort()
  const hash = createHash('sha256')
  for (const file of files) {
    try {
      const content = readFileSync(file)
      hash.update(file).update('\0').update(String(content.length)).update('\0').update(content)
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
    }
  }
  return hash.digest('hex')
}

function watchSource(path, level) {
  if (!existsSync(path)) return
  let fingerprint = sourceFingerprint(path)
  const watcher = watch(path, { recursive: true }, (_event, file) => {
    if (file && !sourceExtension.test(file)) return
    try {
      // 打包可能刷新文件元数据，内容相同的事件不触发下一次构建。
      const current = sourceFingerprint(path)
      if (current === fingerprint) return
      fingerprint = current
      scheduleBuild(level)
    } catch (error) {
      if (!stopping) console.error('检查桌面源码变更失败：' + error.message)
    }
  })
  watcher.on('error', error => console.error('桌面源码监听失败：' + error.message))
  watchers.push(watcher)
}

try {
  await buildWorkspace()
  await runBuild(desktopBuild)
  if (stopping) throw new Error('桌面开发已停止')
  vite = spawn(process.execPath, viteArgs, {
    cwd: ui,
    stdio: 'inherit',
    env: { ...process.env, ...bridge },
  })
  vite.on('exit', code => { if (!stopping) stop(code || 1) })
  vite.on('error', error => { console.error(error.message); stop(1) })
  await waitForVite()
  if (!stopping) {
    // 提前打印：Electron 启动横幅和 Vite 输出会淹没这行，浏览器预览地址要一眼可见。
    if (port !== preferredPort) console.log(`端口 ${preferredPort} 已被占用，改用 ${port}`)
    console.log(`\n  桌面共享预览地址（与 Electron 共用模型、IM 和会话）\n  → ${devUrl}\n`)
    if (loopScope) console.log(`  LoopScope trace 已开启 → ${loopScope.endpoint}\n`)
    launchElectron()
  }
  await waitForDesktopPreview()
  if (!stopping) {
    for (const source of ['main', 'preload'])
      watchSource(resolve(desktop, 'src', source), 1)
    watchSource(resolve(root, 'packages/desktop-contracts/src'), 1)
    watchSource(resolve(root, 'packages/cli/src'), 1)
    for (const pkg of compiledPackages) {
      const directory = resolve(desktop, '../../packages', pkg)
      for (const source of ['src', 'native', 'resources']) watchSource(resolve(directory, source), 2)
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  stop(1)
}
