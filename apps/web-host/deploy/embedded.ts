// 单容器入口由 tini 托管。只有挂载准备和进程管理使用容器初始身份。
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'

const env = { ...process.env }
const pg = '/usr/lib/postgresql/19/bin/'
const data = '/data/postgres'
const services: ChildProcess[] = []
const local = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }
let stopping = false

function identity(name: string) {
  const id = (flag: string) => Number(execFileSync('id', [flag, name], { encoding: 'utf8' }).trim())
  return { uid: id('-u'), gid: id('-g') }
}
const web = identity('node')
const postgres = identity('postgres')
const redis = identity('redis')

function directory(path: string, owner: typeof web, mode = 0o700) {
  if (!existsSync(path)) mkdirSync(path, { mode })
  const stat = lstatSync(path)
  if (!stat.isDirectory()) throw new Error('持久化挂载必须使用真实目录')
  if (stat.uid !== owner.uid) {
    if (owner === web) chownSync(path, owner.uid, owner.gid)
    else execFileSync('chown', ['-Rh', owner.uid + ':' + owner.gid, path])
  }
  chmodSync(path, mode)
}

function secret(name: string) {
  const path = '/config/' + name
  if (!existsSync(path)) {
    const temp = path + '.' + randomBytes(8).toString('hex')
    writeFileSync(temp, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 })
    renameSync(temp, path)
  }
  if (!lstatSync(path).isFile()) throw new Error('持久化密钥文件无效')
  const value = readFileSync(path, 'utf8').trim()
  if (!value) throw new Error('持久化密钥为空')
  return value
}

function start(command: string, args: string[], owner: typeof web, environment = local as NodeJS.ProcessEnv) {
  if (stopping) throw new Error('启动已取消')
  // 初始化需要调整数据卷属主。Web 服务启动时单独清空能力边界和附加组，不影响数据库进程。
  const child = owner === web
    ? spawn('/usr/bin/setpriv', ['--bounding-set=-all', '--no-new-privs', '--clear-groups',
        '--reuid=' + web.uid, '--regid=' + web.gid, '--', command, ...args], { env: environment, stdio: 'inherit' })
    : spawn(command, args, { ...owner, env: environment, stdio: 'inherit' })
  services.push(child)
  child.once('error', () => void stop(1))
  child.once('exit', () => void stop(1))
  return child
}

async function stop(code: number) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of services.reverse()) {
    if (!child.pid || child.exitCode !== null || child.signalCode) continue
    await new Promise<void>(resolve => {
      child.once('exit', () => resolve())
      child.kill('SIGTERM')
    })
  }
}
process.on('SIGTERM', () => void stop(0))
process.on('SIGINT', () => void stop(0))

async function waitReady(command: string, args: string[], owner: typeof web) {
  for (let attempt = 0; attempt < 120 && !stopping; attempt++) {
    try {
      execFileSync(command, args, { ...owner, env: local, stdio: 'ignore', timeout: 2000 })
      return
    } catch { await delay(250) }
  }
  throw new Error('内置服务未就绪')
}

function checkCluster() {
  if (existsSync(data) && !lstatSync(data).isDirectory()) throw new Error('数据库挂载必须使用真实目录')
  const version = data + '/PG_VERSION'
  const fresh = !existsSync(version)
  if (!fresh && readFileSync(version, 'utf8').trim() !== '19')
    throw new Error('数据库大版本不兼容，请先将原库备份并迁移到 PostgreSQL 19')
  if (fresh && ((existsSync(data) && readdirSync(data).length) || existsSync('/data/updater/legacy-postgres.imported') ||
      existsSync('/data/updater/legacy-postgres.dump')))
    throw new Error('已有数据库文件或迁移记录，请先核对原库')
}

async function embedded() {
  const user = env.DB__USER || env.GUGU_DB_USER || 'gugu'
  const database = env.DB__NAME || env.GUGU_DB_NAME || 'gugu'
  const fresh = !existsSync(data + '/PG_VERSION')
  directory(data, postgres)
  directory('/data/redis', redis)
  directory('/run/postgresql', postgres)
  const password = env.DB__PASSWORD || env.GUGU_DB_PASSWORD || secret('.postgres-password')
  const options = { ...postgres, env: local, stdio: 'ignore' as const }
  if (fresh) {
    const file = '/run/postgresql/init-' + randomBytes(8).toString('hex')
    writeFileSync(file, password + '\n', { flag: 'wx', mode: 0o600 })
    try {
      chownSync(file, postgres.uid, postgres.gid)
      execFileSync(pg + 'initdb', ['-D', data, '-U', user, '-E', 'UTF8', '--auth-local=trust',
        '--auth-host=scram-sha-256', '--pwfile=' + file], options)
    } finally {
      unlinkSync(file)
    }
  }
  start(pg + 'postgres', ['-D', data, '-h', '127.0.0.1', '-p', '5432', '-k', '/run/postgresql', '-c', 'ssl=off'], postgres)
  await waitReady(pg + 'pg_isready', ['-U', user, '-d', 'postgres'], postgres)
  const query = execFileSync(pg + 'psql', ['-XAt', '-U', user, '-d', 'postgres', '-c', 'SELECT datname FROM pg_database'],
    { ...options, stdio: 'pipe', encoding: 'utf8' })
  if (!query.split('\n').includes(database)) {
    if (!fresh && query.split('\n').some(name => name && !['template0', 'template1', 'postgres'].includes(name)))
      throw new Error('原数据库中找不到指定库名，请检查数据库配置')
    execFileSync(pg + 'createdb', ['-U', user, '--', database], options)
  }
  start('/usr/bin/redis-server', ['--bind', '127.0.0.1', '--dir', '/data/redis', '--appendonly', 'yes'], redis)
  await waitReady('/usr/bin/redis-cli', ['-e', 'ping'], redis)
  env.GUGU_WEBUI_DATABASE_URL = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@127.0.0.1:5432/${encodeURIComponent(database)}`
  env.GUGU_WEBUI_REDIS_URL = 'redis://127.0.0.1:6379/0'
  env.GUGU_WEBUI_REDIS_PASSWORD = ''
  env.GUGU_UPDATE_DEPLOYMENT_MODE = 'standalone'
}

async function main() {
  if (env.GUGU_EMBEDDED_DEPS === '0' || [env.GUGU_DB_HOST, env.GUGU_REDIS_HOST,
    env.GUGU_WEBUI_DATABASE_URL, env.GUGU_WEBUI_REDIS_URL].some(value => value?.trim()))
    throw new Error('一体化镜像仅支持内置数据库和缓存，请先备份并迁移外部数据')
  checkCluster()
  directory('/data', web, 0o711)
  for (const path of ['/config', '/data/users', '/data/byok', '/data/logs']) directory(path, web)
  const legacy = existsSync('/data/.env') ? parseEnv(readFileSync('/data/.env', 'utf8')) : {}
  env.SECRET_KEY ||= env.GUGU_WEBUI_SECRET_KEY || legacy.SECRET_KEY || secret('.secret-key')
  env.ADMIN_PASSWORD ||= legacy.ADMIN_PASSWORD
  env.GUGU_WEBUI_DEPLOYMENT_ENV_FIRST = 'true'
  env.GUGU_DB_PASSWORD ||= legacy.DB__PASSWORD || legacy.GUGU_DB_PASSWORD
  await embedded()
  const entry = 'apps/web-host/deploy/production-entry.mjs'
  const migration = spawn(process.execPath, [entry, 'apps/web-host/dist/migrate.js', 'apply'], { ...web, env, stdio: 'inherit' })
  services.push(migration)
  await new Promise<void>((resolve, reject) => {
    migration.once('error', reject)
    migration.once('exit', code => code === 0 ? resolve() : reject(new Error('数据库迁移失败，请核对版本与备份')))
  })
  start(process.execPath, [entry, 'apps/web-host/dist/main.js'], web, env)
}

main().catch(error => {
  if (stopping) return
  console.error(error instanceof Error && /^[\u4e00-\u9fff]/.test(error.message) ? error.message : '单容器初始化失败，请检查挂载权限和数据库配置')
  void stop(1)
})
