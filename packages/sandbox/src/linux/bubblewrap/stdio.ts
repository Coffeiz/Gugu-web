import { once } from 'node:events'
import { watchSandboxAuthorization } from './authorization.js'
import { spawnBubblewrap } from './resource-scope.js'

/** 标准流服务只能看到固定的默认工作区。没有配置代理、环境继承和自定义挂载入口。 */
export async function openBubblewrapStdio(input: {
  rootfs: string
  directory: { fd: number }
  command: string
  authorizeRunning(): Promise<boolean>
}) {
  const { rootfs, directory, command, authorizeRunning } = input
  if (!command.trim() || command.length > 16384 || command.includes('\0') || !await authorizeRunning())
    throw new Error('标准流沙盒启动被拒绝')
  const cwd = '/workspace/default'
  const { child, terminate: kill } = await spawnBubblewrap({
    rootfs, command, cwd, stdio: true,
    mounts: [{ descriptor: directory.fd, target: cwd, readonly: false }],
  }, 'stdio')
  const stopWatching = watchSandboxAuthorization(authorizeRunning, kill)
  const done = new Promise<{ exitCode: number; timedOut: false }>(resolve => {
    const finish = (code: number | null) => {
      stopWatching()
      resolve({ exitCode: code ?? 1, timedOut: false })
    }
    // exit 可能早于最后一个协议帧。等标准流关闭，避免丢掉服务退出前写出的响应。
    child.once('close', finish)
    child.once('error', () => finish(null))
  })
  const stdin = child.stdin!, stdout = child.stdout!, stderr = child.stderr!
  for (const stream of [stdin, stdout, stderr]) stream.on('error', kill)
  try { await once(child, 'spawn') } catch {
    kill()
    await done
    throw new Error('标准流沙盒启动失败')
  }
  return {
    standardInput: stdin, standardOutput: stdout, standardError: stderr,
    wait: () => done, kill,
    dispose() {
      kill()
      stdin.destroy()
      stdout.destroy()
      stderr.destroy()
    },
  }
}
