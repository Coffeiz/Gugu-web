import { isVerifiedImOwner } from '@gugu/core/agent/scenes/im'
import { evaluateSandboxShell, stableJson, type RunIdentity } from '@gugu/core/agent'
import { Executor, messages } from '@gugu/sandbox/executor'
import {
  ExecutionError, type HarnessExecutorPorts, type HarnessExecutionScope,
  type ExecutionRequest, type ExecutionGrant,
} from '@gugu/sandbox/contracts'
import type { ImActor } from '@gugu/core/im/access'
import { runWhileAuthorized } from '@gugu/sandbox/linux/authorization'
import type { AgentShellSnapshot } from '../../../agent/tools/shell/sandbox.js'
import { executeBubblewrapShell, type ShellMountPlan } from '../../../terminals/sandbox/bubblewrap.js'

export interface ImHarnessSandbox {
  rootfs: string
  read(owner: string, session: string): Promise<AgentShellSnapshot | null>
  mounts(owner: string, workspace: number | null, fullWrite: boolean, cwd: string): Promise<ShellMountPlan>
}

const denied = () => new ExecutionError('denied', messages.denied)
const userRoots = Object.freeze(['/workspace', '/personal', '/project'])

/** IM 的通用执行端口要求已验证主人和完整会话授权。与站内 Shell 共用实时快照和挂载策略。 */
export function createImHarnessExecutorPorts(options: {
  sandbox?: ImHarnessSandbox
  enabled?(): boolean
  identity: RunIdentity
  actor: ImActor
  authorize(signal?: AbortSignal): Promise<boolean>
  confirmed?(scope: HarnessExecutionScope, request: Readonly<ExecutionRequest>, signal?: AbortSignal): Promise<boolean>
}): HarnessExecutorPorts {
  const { sandbox, identity, actor } = options
  const issued = new WeakMap<ExecutionGrant, { snapshot: AgentShellSnapshot; destructive: boolean }>()
  const active = new Map<string, AgentShellSnapshot>()
  async function current(signal?: AbortSignal) {
    signal?.throwIfAborted()
    if (!sandbox || options.enabled?.() !== true || actor.ownerId !== identity.ownerId || !isVerifiedImOwner(actor)
      || !await options.authorize(signal)) throw denied()
    const snapshot = await sandbox.read(identity.ownerId, identity.sessionId)
    if (!snapshot?.facts.fullUserSandboxWrite) throw denied()
    return snapshot
  }

  const executor = new Executor([{
    id: 'bubblewrap',
    capabilities: { filesystem: true, networkDeny: true, uiDeny: true, timeout: true, cancellation: true },
    async execute(policy, signal, onOutput) {
      const snapshot = active.get(policy.requestId)
      if (!sandbox || !snapshot) throw denied()
      const key = stableJson(snapshot)
      const authorized = async () => stableJson(await current(signal)) === key
      if (!await authorized()) throw denied()
      const mount = await sandbox.mounts(identity.ownerId, snapshot.workspaceId, true, policy.cwd)
      try {
        if (!await authorized()) throw denied()
        signal?.throwIfAborted()
      } catch (error) {
        await mount.close()
        throw error
      }
      try {
        const execution = await runWhileAuthorized(authorized, live => executeBubblewrapShell(sandbox.rootfs, mount, {
          command: policy.command, timeout: policy.timeoutMs / 1000, maxOutputChars: policy.maxOutputBytes,
          stopOnOutputLimit: true, egressProxyUrl: snapshot.egressProxyUrl,
        }, policy.confirmed && policy.readwritePaths.length ? 'confirmed' : 'readonly', live,
        (stream, text) => onOutput?.(stream, Buffer.from(text))), signal)
        if (!execution.authorized) throw denied()
        const result = execution.value
        if (result.truncated) throw new ExecutionError('output_limit', messages.output_limit)
        return { stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode ?? 1, timedOut: result.timedOut }
      } catch (error) {
        if (signal?.aborted) throw new ExecutionError('cancelled', messages.cancelled)
        throw error
      }
    },
  }])
  return {
    async authorize(scope, request, signal) {
      if (!sandbox || scope.ownerId !== identity.ownerId || scope.sessionId !== identity.sessionId
        || scope.runId !== identity.runId || request.timeoutMs < 100) throw denied()
      const snapshot = await current(signal)
      const decision = evaluateSandboxShell(request.command, snapshot.facts)
      if (!decision.allowed) throw denied()
      const approval = request.destructive || decision.needsConfirmation || decision.risk === 'write'
      if (approval && !await options.confirmed?.(scope, request, signal)) throw denied()
      // 授权只包含虚拟根的权限上限。执行时仍需从当前用户的工作区查出实际目录并固定句柄。
      const grant: ExecutionGrant = Object.freeze({
        requestId: request.id, backend: 'bubblewrap', command: request.command, cwd: request.cwd,
        confirmed: approval, readonlyPaths: Object.freeze(approval ? ['/skills'] : ['/skills', ...userRoots]),
        readwritePaths: approval ? userRoots : Object.freeze([]), environment: Object.freeze({}),
        timeoutMs: request.timeoutMs, maxOutputBytes: 1_048_576,
      })
      issued.set(grant, { snapshot, destructive: request.destructive })
      return grant
    },
    executor: {
      async execute(request, grant, signal, onOutput) {
        const entry = issued.get(grant)
        issued.delete(grant)
        if (!entry || entry.destructive !== request.destructive || active.has(request.id) || active.size >= 64) throw denied()
        active.set(request.id, entry.snapshot)
        try { return await executor.execute(request, grant, signal, onOutput) }
        finally { active.delete(request.id) }
      },
    },
  }
}
