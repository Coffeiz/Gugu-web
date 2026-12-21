import { constants } from 'node:fs'
import { mkdir, open, readdir, type FileHandle } from 'node:fs/promises'
import { CoreError } from '@gugu/core'
import { UnsafeLocalPathError } from '@gugu/fs/node'
import { runBubblewrapCommand } from '@gugu/sandbox/linux/command'
import type { BubblewrapMount } from '@gugu/sandbox/linux/bubblewrap'
import type { TerminalCommandInput } from '@gugu/core/terminals/command'
import { parseShellTrash, shellTrashPrefix, type ShellTrashCommand } from '../shell/trash.js'
import { isIsolatedWorkspaceWrite } from '../shell/workspace-write.js'
import { classifyShellCommandRisk } from '@gugu/core/agent/security/shell-command-risk'

export interface ShellMountPlan {
  sandboxCwd: string
  writableCwdDescriptor?: number | undefined
  sandboxMounts: readonly BubblewrapMount[]
  trash?(command: ShellTrashCommand, signal: AbortSignal): Promise<number>
  close(): Promise<void>
}

/** 本地目录由 Host 持有到进程退出，终端与 Agent 共享同一执行边界。 */
export async function executeBubblewrapShell(
  rootfs: string,
  mount: ShellMountPlan,
  input: Pick<TerminalCommandInput, 'command' | 'timeout' | 'maxOutputChars'> & { egressProxyUrl?: string; stopOnOutputLimit?: boolean; outputDirectory?: string },
  authorization: 'readonly' | 'workspace' | 'confirmed' | { isolatedWorkspace: string },
  signal: AbortSignal,
  onOutput?: (stream: 'stdout' | 'stderr', text: string) => void,
) {
  let output: FileHandle | undefined
  try {
    // 独立工作区可按 Core 的白名单使用重定向，执行前仍须核对唯一目标挂载。
    if (typeof authorization === 'string' && authorization !== 'confirmed' && classifyShellCommandRisk(input.command) === 'dangerous')
      throw new Error('危险命令未获得确认')
    const removal = parseShellTrash(input.command)
    if (removal) {
      if (authorization !== 'confirmed' || !mount.trash) throw new Error('回收操作未获授权')
      try {
        const count = await mount.trash(removal, signal)
        return { ok: true, exitCode: 0, timedOut: false, stdout: count ? `已移入回收站：${count} 项\n` : '', stderr: '',
          cwd: mount.sandboxCwd, truncated: false }
      } catch (error) {
        if (!(error instanceof CoreError) && !(error instanceof UnsafeLocalPathError)) throw error
        return { ok: false, exitCode: 1, timedOut: false, stdout: '',
          stderr: error instanceof CoreError ? error.message : '删除路径无效',
          cwd: mount.sandboxCwd, truncated: false }
      }
    }
    if (shellTrashPrefix.test(input.command.trim()))
      return { ok: false, exitCode: 1, timedOut: false, stdout: '', stderr: '请使用单条 rm 命令和明确的文件路径',
        cwd: mount.sandboxCwd, truncated: false }
    const writableRoot = authorization === 'readonly' ? undefined : mount.sandboxMounts.find(entry => !entry.readonly
      && isIsolatedWorkspaceWrite(input.command, mount.sandboxCwd, entry.target))?.target
    const mounts = mount.sandboxMounts.map(entry => ({
      ...entry, readonly: !!input.outputDirectory || entry.readonly || entry.target !== writableRoot,
    }))
    if (typeof authorization === 'object') {
      const root = authorization.isolatedWorkspace
      if (root !== writableRoot || !/^\/workspace\/[A-Za-z0-9_-]+$/.test(root)
        || (mount.sandboxCwd !== root && !mount.sandboxCwd.startsWith(`${root}/`)))
        throw new Error('独立沙箱工作目录未授权')
    }
    let cwd = mount.sandboxCwd
    if (input.outputDirectory) {
      const denied = (stderr: string) => ({ ok: false, executed: false, exitCode: 1, timedOut: false, stdout: '', stderr, cwd, truncated: false })
      if (authorization !== 'confirmed' || mount.writableCwdDescriptor === undefined || mounts.length >= 64
        || !/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]{0,99}$/u.test(input.outputDirectory))
        return denied('产物目录无效或当前目录未获写入授权。请绑定可写工作区。')
      // 只开放全新的空目录。既有目录、父目录和其他挂载均不得借脚本获得写权限。
      const path = `/proc/self/fd/${mount.writableCwdDescriptor}/${input.outputDirectory}`
      signal.throwIfAborted()
      try {
        await mkdir(path, { mode: 0o700 })
      } catch (error) {
        return denied((error as NodeJS.ErrnoException).code === 'EEXIST' ? '产物目录已存在。新增文本文件请将 cwd 指向已有目录，省略 output_dir，使用 printf 重定向到新文件。' : '无法创建产物目录。')
      }
      output = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)
      if ((await readdir(`/proc/self/fd/${output.fd}`)).length) throw new Error('产物目录已变化')
      cwd += '/' + input.outputDirectory
      mounts.push({ descriptor: output.fd, target: cwd, readonly: false })
    }
    const result = await runBubblewrapCommand({
      rootfs, mounts, cwd, command: input.command, egressProxyUrl: input.egressProxyUrl,
    }, {
      timeoutMs: Math.ceil(input.timeout * 1000),
      outputBytes: Math.min(1_048_576, input.maxOutputChars * 4),
      stopOnOutputLimit: input.stopOnOutputLimit,
    }, signal, onOutput)
    const truncate = (value: string) => Array.from(value).slice(0, input.maxOutputChars).join('')
    const stdout = truncate(result.stdout), stderr = truncate(result.stderr)
    return { ...result, stdout, stderr, cwd,
      truncated: result.truncated || stdout !== result.stdout || stderr !== result.stderr }
  } finally {
    await Promise.all([output?.close(), mount.close()])
  }
}
