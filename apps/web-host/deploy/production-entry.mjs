import { accessSync, constants, lstatSync, mkdirSync } from 'node:fs'
import { execve, execPath } from 'node:process'

const env = { ...process.env }
const encode = encodeURIComponent
if (!env.GUGU_WEBUI_DATABASE_URL?.trim() && env.GUGU_DB_HOST?.trim()) {
  const user = encode(env.GUGU_DB_USER)
  const password = encode(env.GUGU_DB_PASSWORD)
  const database = encode(env.GUGU_DB_NAME)
  env.GUGU_WEBUI_DATABASE_URL =
    `postgresql://${user}:${password}@${env.GUGU_DB_HOST}:${env.GUGU_DB_PORT}/${database}`
}
if (!env.GUGU_WEBUI_REDIS_URL?.trim() && env.GUGU_REDIS_HOST?.trim()) {
  const password = env.GUGU_WEBUI_REDIS_PASSWORD || env.GUGU_REDIS_PASSWORD
  const auth = password ? `:${encode(password)}@` : ''
  env.GUGU_WEBUI_REDIS_URL = `redis://${auth}${env.GUGU_REDIS_HOST}:${env.GUGU_REDIS_PORT}/0`
}

// 空绑定挂载会遮住镜像内的 users 目录。迁移和检查命令无需写入文件库。
const storage = env.STORAGE__LOCAL_PATH?.trim()
if (process.argv[2] === 'apps/web-host/dist/main.js' && storage) {
  try {
    mkdirSync(storage, { recursive: true, mode: 0o700 })
    if (!lstatSync(storage).isDirectory()) throw new Error('用户存储路径不是目录')
    accessSync(storage, constants.R_OK | constants.W_OK | constants.X_OK)
  } catch {
    console.error('用户存储目录不可用，请检查数据挂载及读写权限。')
    process.exit(1)
  }
}

// 用同一环境启动服务或迁移命令，Node 保持为容器主进程。
execve(execPath, [execPath, ...process.argv.slice(2)], env)
