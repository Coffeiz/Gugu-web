import type { DeltaState } from '@gugu/updater/contracts'
// 运行于 Docker 宿主机。Web 容器只能访问专用套接字，不能指定路径、命令或镜像。
import { createServer } from 'node:http'
import { chmod, link, lstat, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { inspectPatch, pack, restore } from '@gugu/updater/node'

const [action, oldFile, nextFile, patchFile, approval, activate] = process.argv.slice(2)
const run = promisify(execFile)
if (action === 'pack' && oldFile && nextFile && patchFile) {
  console.log(await pack(resolve(oldFile), resolve(nextFile), resolve(patchFile)))
} else if (action === 'serve' && oldFile && nextFile && patchFile && /^[a-f0-9]{64}$/.test(approval) && activate) {
  const base = resolve(oldFile), target = resolve(nextFile), patch = resolve(patchFile)
  const hook = resolve(activate)
  const info = await inspectPatch(base, patch, approval)
  if (!(await lstat(hook)).isFile() || (await lstat(hook)).mode & 0o022) throw new Error('部署脚本必须为不可由组或其他用户写入的普通文件')
  await mkdir('control', { recursive: true, mode: 0o755 })
  const state: DeltaState = { id: approval, bytes: info.bytes, size: info.size, phase: 'ready' }
  const receipt = '.started-' + approval
  // 独占收据阻止进程重启后重放。中断时必须先由宿主机检查实际部署状态。
  try {
    await lstat(receipt)
    throw new Error('该更新已受理，请核对部署结果')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  async function apply() {
    try {
      await writeFile(receipt, approval, { flag: 'wx', mode: 0o600 })
      await restore(base, patch, approval, async tar => {
        await link(tar, target)
        await run('docker', ['image', 'load', '--input', tar])
        // 宿主机固定的部署脚本负责备份、重建、健康检查和失败回退。
        await run(hook, [], { timeout: 30 * 60_000 })
      })
      state.phase = 'done'
    } catch { state.phase = 'failed' }
    console.log(state.phase === 'done' ? '升级已完成' : '升级失败，请检查宿主机部署状态')
  }
  const server = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'GET' && req.url === '/status') return res.end(JSON.stringify(state))
    if (req.method !== 'POST' || req.url !== '/apply/' + approval || state.phase !== 'ready')
      return res.writeHead(409).end()
    state.phase = 'running'
    res.writeHead(202).end(JSON.stringify(state))
    void apply()
  })
  server.listen('control/update.sock', async () => {
    await chmod('control/update.sock', 0o660)
    console.log('差分更新已就绪')
  })
} else throw new Error('用法：pack 旧归档 新归档 补丁，或 serve 旧归档 新归档输出 补丁 可信清单摘要 部署脚本')
