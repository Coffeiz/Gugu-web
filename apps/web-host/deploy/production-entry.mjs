import { execve, execPath } from 'node:process'

const env = { ...process.env }
const encode = encodeURIComponent
if (!env.GUGU_WEBUI_DATABASE_URL?.trim()) {
  const user = encode(env.GUGU_DB_USER)
  const password = encode(env.GUGU_DB_PASSWORD)
  const database = encode(env.GUGU_DB_NAME)
  env.GUGU_WEBUI_DATABASE_URL =
    `postgresql://${user}:${password}@${env.GUGU_DB_HOST}:${env.GUGU_DB_PORT}/${database}`
}
if (!env.GUGU_WEBUI_REDIS_URL?.trim()) {
  const password = env.GUGU_WEBUI_REDIS_PASSWORD || env.GUGU_REDIS_PASSWORD
  const auth = password ? `:${encode(password)}@` : ''
  env.GUGU_WEBUI_REDIS_URL = `redis://${auth}${env.GUGU_REDIS_HOST}:${env.GUGU_REDIS_PORT}/0`
}

// 用同一环境启动服务或迁移命令；Node 保持为容器主进程。
execve(execPath, [execPath, ...process.argv.slice(2)], env)
