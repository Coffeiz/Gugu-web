// pnpm 12 起在 Windows 上以原生可执行文件分发，npm_execpath 指向 pnpm.exe；
// 旧脚本一律用 `node <npm_execpath>` 启动，遇到原生二进制会直接报 ERR_UNKNOWN_FILE_EXTENSION。
// 这里集中识别 pnpm 的入口形态：JS 入口交给 Node，原生可执行文件直接运行。
import { existsSync } from 'node:fs'
import { extname } from 'node:path'

export interface PnpmInvocation {
  /** 实际执行的命令：原生可执行文件为 pnpm 自身，JS 入口为 Node。 */
  command: string
  /** 传给命令的参数。 */
  args: string[]
  /** Windows 下执行 .cmd/.bat 需要经过 shell。 */
  shell: boolean
  /** 是否来自当前 pnpm 进程的真实入口；false 表示回退到 PATH 上的 pnpm 命令。 */
  fromCurrentProcess: boolean
}

const scriptExtensions = new Set(['.js', '.cjs', '.mjs'])
const shellExtensions = new Set(['.cmd', '.bat'])

/** 只有 pnpm 自己的入口才能用于 pnpm 调用，避免把 npm 的入口当成 pnpm 使用。 */
function isPnpmEntry(execPath: string, env: NodeJS.ProcessEnv) {
  if ((env.npm_config_user_agent ?? '').startsWith('pnpm/')) return true
  return /pnpm/i.test(execPath)
}

/** 解析 pnpm 调用方式；优先复用当前 pnpm 进程入口，找不到时回退到 PATH 上的 pnpm。 */
export function resolvePnpmInvocation(args: string[], env: NodeJS.ProcessEnv = process.env): PnpmInvocation {
  const execPath = env.npm_execpath?.trim()
  if (execPath && existsSync(execPath) && isPnpmEntry(execPath, env)) {
    const extension = extname(execPath).toLowerCase()
    if (scriptExtensions.has(extension))
      return {
        command: env.npm_node_execpath || process.execPath,
        args: [execPath, ...args],
        shell: false,
        fromCurrentProcess: true,
      }
    return { command: execPath, args: [...args], shell: shellExtensions.has(extension), fromCurrentProcess: true }
  }
  return { command: 'pnpm', args: [...args], shell: process.platform === 'win32', fromCurrentProcess: false }
}
