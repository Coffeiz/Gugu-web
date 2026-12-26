import { runWhileAuthorized } from '@gugu/sandbox/authorization'
import type { RuntimeLog } from '@gugu/log/runtime'
import { createHash } from 'node:crypto'
import { actionApprovalMode, createHostShellGrants, evaluateSandboxShell, sandboxExecutionPlan, stableJson, type RunIdentity, type ToolResult } from '@gugu/core/agent'
import { createAgentShellTool } from '@gugu/core/tools'
import { executeBubblewrapShell, type ShellMountPlan } from '../../../terminals/sandbox/bubblewrap.js'
import { parseShellTrash } from '../../../terminals/shell/trash.js'
import { SandboxWorkingDirectoryError } from '../../../terminals/sandbox/mounts.js'
import type { createWebAgentToolConfirmation } from '../confirm.js'
import { executeAgentSystemShell } from './system.js'
import { isIsolatedWorkspaceWrite } from '../../../terminals/shell/workspace-write.js'

type Confirmation = ReturnType<typeof createWebAgentToolConfirmation>
export type AgentShellSnapshot = {
  egressProxyUrl?: string
  workspaceId: number | null
  workspaceTarget: string
  isolatedWorkspace?: string
  securityVersion?: number
  systemEnabled?: boolean
  automaticModeEnabled?: boolean
  facts: Parameters<typeof evaluateSandboxShell>[1]
}

const rejected = (error: string): ToolResult => ({
  kind: 'completed', successful: false, mutated: false, executed: false, value: { error },
})
const hostGrants = createHostShellGrants(30 * 60 * 1000)

/** 每次准备、确认及执行都使用绑定当前 Run 的可信授权。 */
export function createWebAgentShell(options: {
  background?: import('@gugu/core/agent').BackgroundShell
  recheck?(identity: RunIdentity): Promise<AgentShellSnapshot | null>
  log?: RuntimeLog
  rootfs: string
  read(identity: RunIdentity, signal: AbortSignal): Promise<AgentShellSnapshot | null>
  mounts(owner: string, workspaceId: number | null, fullWrite: boolean, cwd: string): Promise<ShellMountPlan>
  confirmation: Confirmation
  claim(reference: Parameters<Confirmation['claim']>[1], signal: AbortSignal): Promise<boolean>
}) {
  return createAgentShellTool(async (input, scope, call) => {
    const { identity, signal } = scope
    const initial = await options.read(identity, signal)
    if (!initial) return rejected('当前会话没有可用的 Shell 执行范围')
    const system = input.scope === 'system'
    if (system && initial.systemEnabled !== true) return rejected('管理员和当前用户均需开启 system Shell')
    if (input.output_dir && (system || parseShellTrash(input.command)))
      return rejected('新建产物目录仅支持沙盒内的非回收命令')
    const isolatedWorkspace = !input.output_dir && !system && initial.isolatedWorkspace
      && isIsolatedWorkspaceWrite(input.command, input.cwd, initial.isolatedWorkspace)
      ? initial.isolatedWorkspace : null
    const trash = !system && parseShellTrash(input.command)
    if (input.background && trash) return rejected('移入回收站请使用同步 Shell')
    const facts = trash ? { ...initial.facts, userDangerousEnabled: true } : initial.facts
    const decision = evaluateSandboxShell(input.command, facts, { isolatedWorkspaceWrite: isolatedWorkspace !== null })
    if (!decision.allowed) return rejected(decision.reason)
    const snapshotKey = stableJson(initial)
    let launched = false
    const stillAuthorized = async () => {
      const current = launched && options.recheck ? await options.recheck(identity) : await options.read(identity, signal)
      return current !== null && stableJson(current) === snapshotKey
    }
    const plan = sandboxExecutionPlan(decision, {
      automatic: initial.automaticModeEnabled === true, createsOutput: !!input.output_dir, hasResolution: scope.resolution !== null,
    })
    const systemMode = () => actionApprovalMode(
      initial.automaticModeEnabled || hostGrants.permits(identity, snapshotKey) ? 'never' : 'ask',
      true, scope.resolution !== null,
    )
    const mode = system ? systemMode() : plan.mode
    if (mode === 'request' || mode === 'verify') {
      const digest = (value: string) => createHash('sha256').update(value).digest('hex')
      const argsDigest = digest(stableJson(input))
      const snapshot = {
        ...(initial.workspaceId === null ? { targetRefs: { workspace: ['personal'] } }
          : { targetIds: { workspace_id: [initial.workspaceId] } }),
        targetsDigest: digest(initial.workspaceTarget), versionsDigest: digest(snapshotKey),
        displaySummary: `${system ? '允许此会话在未来 30 分钟以 Web Host 服务账号执行系统命令，可访问该账号的数据和网络' : trash ? '将授权路径移入回收站（可恢复）' : input.output_dir ? '在沙盒内新建产物目录并执行命令：' + input.output_dir : '在沙箱内执行命令'}：${Array.from(input.command).slice(0, 240).join('')}${input.description ? `\n操作说明：${input.description}` : ''}`,
      }
      if (mode === 'request') {
        const prepared = await options.confirmation.gate.prepare(call, scope, argsDigest, snapshot)
        return prepared.ok ? { kind: 'waiting', interaction: prepared.value } : rejected('无法申请 Shell 执行确认')
      }
      const approved = await options.confirmation.gate.verify(call, scope, argsDigest, snapshot)
      if (!approved.ok || !await options.claim(approved.value, signal)) return rejected('Shell 执行确认无效或已过期')
    } else if (mode === 'stale') {
      return rejected('命令确认对应的权限已变化')
    }
    if (!await stillAuthorized()) return rejected('Shell 执行权限已变化')
    if (system && mode === 'verify') hostGrants.approve(identity, snapshotKey)
    if (system && mode === 'execute' && systemMode() !== 'execute') return rejected('宿主机 Shell 授权已过期')
    const run = async (live: AbortSignal, seconds: number): Promise<ToolResult> => {
      if (system) {
        const result = await executeAgentSystemShell({
          command: input.command, cwd: input.cwd, timeout: seconds, maxOutputChars: input.max_output_chars,
        }, live)
        options.log?.('sandbox.system_completed', { ok: result.ok, timedOut: result.timed_out })
        return { kind: 'completed', successful: result.ok, mutated: true, executed: true, value: result }
      }
      let mount: ShellMountPlan
      try {
        mount = await options.mounts(identity.ownerId, initial.workspaceId, decision.fullUserSandboxWrite, input.cwd)
      } catch (error) {
        live.throwIfAborted()
        if (error instanceof SandboxWorkingDirectoryError)
          return rejected('工作目录无效或未授权，命令未执行。可省略 cwd 并执行 pwd 核对当前目录。写入前请确认目标工作区已绑定且可写。')
        options.log?.('sandbox.command_failed', { error })
        return rejected('沙盒挂载准备失败，命令未执行。请检查工作区是否存在及其访问权限。')
      }
      try {
        if (!await stillAuthorized() || live.aborted) {
          await mount.close()
          return rejected('Shell 执行权限已变化')
        }
      } catch (error) {
        await mount.close()
        throw error
      }
      const result = await executeBubblewrapShell(options.rootfs, mount, {
        command: input.command, timeout: seconds, maxOutputChars: input.max_output_chars,
        egressProxyUrl: initial.egressProxyUrl, ...(input.output_dir ? { outputDirectory: input.output_dir } : {}),
      }, isolatedWorkspace ? { isolatedWorkspace } : plan.writable ? 'confirmed' : 'readonly', live)
      const executed = !('executed' in result) || result.executed !== false
      return { kind: 'completed', successful: result.ok, mutated: executed && plan.writable, executed, value: {
        ok: result.ok, stdout: result.stdout, stderr: result.stderr, exit_code: result.exitCode,
        timed_out: result.timedOut, truncated: result.truncated, cwd: result.cwd, scope: 'sandbox', network_access: initial.egressProxyUrl ? 'egress' : 'none',
      } }
    }
    try {
      const execute = async (live: AbortSignal, seconds: number) => {
        const execution = await runWhileAuthorized(stillAuthorized, current => run(current,seconds), live)
        return execution.authorized ? execution.value : rejected('Shell 执行权限已变化')
      }
      if (input.background && options.background) {
        signal.throwIfAborted()
        launched = true
        return options.background.launch(identity,call.id,input,input.scope,execute)
      }
      return await execute(signal,input.timeout)
    } catch (error) {
      options.log?.('sandbox.command_failed', { error })
      throw error
    }
  }, undefined, true, true, !!options.background)
}
