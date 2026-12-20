import { existsSync, watch } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createConnection } from 'node:net'

const host = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(host, '../..')
const tsc = resolve(host, 'node_modules/typescript/bin/tsc')
const packages = ['updater', 'log', 'loopscope', 'charts', 'scheduler', 'sandbox', 'database', 'email', 'auth', 'users', 'fs', 'search', 'core', 'gateway']
const manifests = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc']
const hostArgs = ['--import', 'tsx', 'src/main.ts']
const uiDir = resolve(root, 'apps/ui')
const uiViteEntry = resolve(uiDir, 'node_modules/vite/bin/vite.js')
const uiDevEnabled = !['0', 'false', 'no', 'off'].includes((process.env.GUGU_UI_DEV ?? '').toLowerCase())
const uiDevPort = Number(process.env.GUGU_UI_DEV_PORT) || 5173
const hostPort = Number(process.env.GUGU_WEBUI_PORT) || 9595
const LOOPSCOPE_ENDPOINT_DEFAULT = 'http://127.0.0.1:4320'
const LOOPSCOPE_ENABLED_PATTERN = /^(1|true|yes|on)$/i

/** 采集器在线时默认接入 LoopScope；显式设置 LOOPSCOPE_ENABLED 时以用户为准。 */
async function resolveLoopScopeEnv() {
  const endpoint = process.env.LOOPSCOPE_ENDPOINT?.trim() || LOOPSCOPE_ENDPOINT_DEFAULT
  const explicit = process.env.LOOPSCOPE_ENABLED?.trim()
  if (explicit !== undefined) return LOOPSCOPE_ENABLED_PATTERN.test(explicit) ? { endpoint } : undefined
  const { hostname, port } = new URL(endpoint)
  const online = await new Promise(resolve => {
    const socket = createConnection({ host: hostname, port: Number(port) })
    const finish = value => { socket.destroy(); resolve(value) }
    socket.setTimeout(1000, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
  return online ? { endpoint } : undefined
}

const loopScope = await resolveLoopScopeEnv()
const hostEnv = { ...process.env, ...(loopScope ? { LOOPSCOPE_ENABLED: 'true', LOOPSCOPE_ENDPOINT: loopScope.endpoint } : {}) }
if (loopScope) console.log(`LoopScope trace 已开启 → ${loopScope.endpoint}`)
const watchers = []
let runningHost
let runningUi
let build
let timer
let stopping = false
let rebuilding = false
let revision = 0
let installNeeded = true
let sharedBuildNeeded = true
let skillsBuildNeeded = true

function launch(command, args, cwd, env = process.env) {
  const child = spawn(command, args, { cwd, stdio: 'inherit', ...(env ? { env } : {}) })
  const exited = new Promise<{code:number|null,signal:NodeJS.Signals|null}>((finish, reject) => {
    child.once('error', reject)
    child.once('exit', (code, signal) => finish({ code, signal }))
  })
  return { child, exited }
}

async function stopHost(hostProcess) {
  hostProcess.child.kill('SIGTERM')
  // 开发宿主关闭 HTTP 后仍可能被依赖的长连接保活。
  const deadline = setTimeout(() => hostProcess.child.kill('SIGKILL'), 30_000)
  deadline.unref()
  try { await hostProcess.exited }
  finally { clearTimeout(deadline) }
}

async function run(label, args, { command = process.execPath, cwd = host } = {}) {
  if (stopping) throw new Error('开发监听已停止')
  const task = launch(command, args, cwd)
  build = task
  try {
    const { code, signal } = await task.exited
    if (code !== 0) throw new Error(`${label}失败（${code ?? signal}）`)
  } finally { build = undefined }
}

/** 前端热更新：并行拉起 UI 的 Vite 开发服务器，后端与前端共用一个启动入口。 */
function startUiDev() {
  if (!uiDevEnabled || runningUi || stopping) return
  if (!existsSync(uiViteEntry)) {
    console.warn('未找到 UI 开发服务器入口，前端热更新不可用；请先完成依赖安装')
    return
  }
  const env = {
    ...process.env,
    GUGU_UI_DEV_PORT: String(uiDevPort),
    VITE_API_PROXY_TARGET: `http://127.0.0.1:${hostPort}`,
  }
  const task = launch(process.execPath, [uiViteEntry], uiDir, env)
  runningUi = task
  void task.exited.then(({ code, signal }) => {
    if (runningUi === task) runningUi = undefined
    if (!stopping) console.error(`UI 开发服务器已退出（${code ?? signal}），前端热更新不可用`)
  }, error => {
    if (!stopping) console.error('UI 开发服务器启动失败：', error.message)
  })
  console.log(`UI 开发服务器启动中 → http://127.0.0.1:${uiDevPort}`)
}

async function prepare() {
  if (installNeeded) {
    await run('开发依赖安装', ['pnpm', 'install', '--frozen-lockfile', '--prefer-offline'], { command: 'corepack', cwd: root })
  }
  if (sharedBuildNeeded) {
    for (const name of packages) {
      const project = resolve(root, 'packages', name)
      await run(`${name} 编译`, [tsc, '-p', project, '--incremental', '--noEmitOnError',
        '--tsBuildInfoFile', resolve(project, 'dist/.dev.tsbuildinfo')])
    }
    await run('图表包检查', [resolve(root, 'packages/charts/scripts/build.ts')])
  }
  if (skillsBuildNeeded || !existsSync(resolve(root, 'packages/core/dist/agent/skills/bundled.js'))) {
    await run('内置技能编译', [resolve(root, 'packages/core/scripts/build-skills.ts')])
  }
  await run('Web Host 类型检查', [tsc, '-p', 'tsconfig.build.json', '--noEmit', '--incremental',
    '--tsBuildInfoFile', 'dist/.dev-check.tsbuildinfo'])
  // MXC 的 CommonJS 探测 Worker 会继承 --input-type，强制 ESM 会导致探测超时。
  // 导入完成后立即退出。若顶层 await 一直未完成且事件循环已空，仍按失败处理。
  await run('Web Host 模块检查', ['--import', 'tsx', '-e',
    "process.exitCode = 1; import('./src/main.ts').then(() => process.exit(0))"])
}

/** 首先完成安装和编译。编译中新增的变更要重新检查后才能切换进程。 */
async function rebuild() {
  if (stopping || rebuilding) return
  const target = revision
  rebuilding = true
  try {
    await prepare()
    if (stopping || revision !== target) return
    if (runningHost) await stopHost(runningHost)
    if (stopping || revision !== target) return
    installNeeded = sharedBuildNeeded = skillsBuildNeeded = false
    const next = launch(process.execPath, hostArgs, host, hostEnv)
    runningHost = next
    void next.exited.then(({ code, signal }) => {
      if (!stopping && runningHost === next && !rebuilding)
        console.error(`Web Host 已退出（${code ?? signal}），等待下一次源码变更`)
    }, error => {
      if (!stopping) console.error('Web Host 启动失败：', error.message)
    }).finally(() => { if (runningHost === next) runningHost = undefined })
    console.log('开发检查通过，已启动 Web Host')
    startUiDev()
  } catch (error) {
    if (!stopping) console.error(`${error.message}，保留当前 Web Host，等待下一次源码变更`)
  } finally {
    rebuilding = false
    if (revision !== target) schedule()
  }
}

function schedule() {
  if (stopping) return
  clearTimeout(timer)
  timer = setTimeout(() => void rebuild(), 500)
}

function changed({ install = false, shared = false, skills = false } = {}) {
  revision++
  installNeeded ||= install
  sharedBuildNeeded ||= shared || install
  skillsBuildNeeded ||= skills || shared || install
  schedule()
}

function observe(directory, recursive, accept, flags = undefined) {
  if (!existsSync(directory)) return
  const watcher = watch(directory, { recursive }, (_event, file) => {
    if (!file || accept(file)) changed(flags)
  })
  watcher.on('error', error => console.error('开发文件监听失败：', error.message))
  watchers.push(watcher)
}

const isSource = file => /\.(?:[cm]?[jt]s|json|md|sql)$/u.test(file)
observe(root, false, file => manifests.includes(file), { install: true })
observe(host, false, file => file === 'package.json' || /^tsconfig.*\.json$/.test(file), { install: true })
for (const path of ['src', 'assets']) observe(resolve(host, path), true, isSource)
for (const name of packages) {
  const project = resolve(root, 'packages', name)
  observe(project, false, file => file === 'package.json', { install: true })
  observe(project, false, file => /^tsconfig.*\.json$/.test(file), { shared: true })
  for (const path of ['src', 'resources', 'scripts']) observe(resolve(project, path), true, isSource, { shared: true })
}

function stop() {
  if (stopping) return
  stopping = true
  clearTimeout(timer)
  for (const watcher of watchers) watcher.close()
  build?.child.kill('SIGTERM')
  if (runningUi) runningUi.child.kill('SIGTERM')
  if (runningHost) void stopHost(runningHost)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
void rebuild()
