import { accessSync, constants, lstatSync, mkdirSync } from 'node:fs'
import { execve, execPath } from 'node:process'

const env = { ...process.env }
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
