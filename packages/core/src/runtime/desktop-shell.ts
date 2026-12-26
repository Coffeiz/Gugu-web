import { runWhileAuthorized } from '@gugu/sandbox/authorization'
import { randomUUID } from 'node:crypto'
import { createHostShellGrants, evaluateSandboxShell, sandboxExecutionPlan } from '../agent/security/shell-policy.js'
import { isIsolatedWorkspaceWrite } from '../agent/security/workspace-write.js'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { desktopTrashTarget, parseDesktopTrashCommand } from './desktop-shell-trash.js'
import { executeDesktopHostShell } from './desktop-host-shell.js'
import type { Database } from '../data/schema.js'
import type { Kysely } from 'kysely'
import { shellActivity } from '@gugu/sandbox/activity'
import { Executor } from '@gugu/sandbox/executor'
import { desktopShellPlatform } from '@gugu/sandbox/desktop'
import { ExecutionError } from '@gugu/sandbox/contracts'
import { createDesktopAgentShellTool, type AgentShellInput, type DesktopShellInput } from '../agent/tools/shell/index.js'
import { actionApprovalMode } from '../agent/tools/confirmation.js'
import type { createSqliteToolConfirmation } from '../agent/interactions/sqlite-confirmation.js'
import type { ToolResult } from '../agent/models.js'

const hostGrants = createHostShellGrants(30 * 60 * 1000)
const localShellGrants = createHostShellGrants(30 * 60 * 1000)
export type DesktopShellMode = { mode: 'local' | 'isolated'; revision: string }

export type DesktopHostAccess = { automaticMode: boolean; shellEnabled: boolean; dangerousEnabled: boolean }

export function desktopHostAuthorization(access: DesktopHostAccess, identity: import('../agent/models.js').RunIdentity, digest: (value: unknown) => string) {
  const platform = desktopShellPlatform()
  if (!platform || !access.shellEnabled) return null
  const version = digest([platform.id, access.shellEnabled, access.dangerousEnabled])
  return {
    version,
    permits: () => access.automaticMode || hostGrants.permits(identity, version),
    approve: () => hostGrants.approve(identity, version),
  }
}

export function isAmbiguousWindowsShellWorkdir(workdir: string) {
  const path = workdir.replaceAll('/', '\\')
  if (/^[a-z]:(?!\\)/iu.test(path)) return true
  if (!path.startsWith('\\')) return false
  return !/^\\\\(?![?.]\\)[^\\]+\\[^\\]+/u.test(path)
}

export async function createDesktopShellTool(
  db: Kysely<Database>,
  confirmation: ReturnType<typeof createSqliteToolConfirmation>,
  digest: (value: unknown) => string,
  resolveAccess: (scope: import('../agent/tools/contracts.js').ToolScope) => Promise<DesktopHostAccess | null>,
  readSharedWorkspace?: () => Promise<{ path: string; identity: string } | null>,
  permissionIdentity?: import('../agent/models.js').RunIdentity,
  moveToTrash?: (target: Awaited<ReturnType<typeof desktopTrashTarget>>, cwd: string, workspace: string | undefined, signal: AbortSignal) => Promise<unknown>,
  readExecutionMode?: () => Promise<DesktopShellMode>,
  background?: import('../agent/tools/shell/tasks.js').BackgroundShell,
  currentAccess?: (identity: import('../agent/models.js').RunIdentity, signal: AbortSignal) => Promise<DesktopHostAccess | null>,
) {
  const platform = desktopShellPlatform()
  if (!platform) return undefined
  const diagnostics = await platform.diagnostics()
  const fail = (error: string): ToolResult => ({
    kind: 'completed', successful: false, executed: false, mutated: false, value: { error },
  })
  async function readAccess(scope: import('../agent/tools/contracts.js').ToolScope) {
    await scope.assertCurrentRun?.()
    return resolveAccess(scope)
  }

  return createDesktopAgentShellTool(async (input, scope, call) => {
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]|\r(?!\n)/u.test(input.command))
      return fail('Shell 命令包含无法安全显示的控制字符')
    const access = await readAccess(scope)
    if (!access) return fail('当前运行没有 Shell 执行资格，请检查运行是否已中断或被替换')
    const { workdir } = input
    if (!workdir || /[\p{Cc}\p{Cf}]/u.test(workdir)) return fail('工作目录无效')
    if (process.platform === 'win32' && isAmbiguousWindowsShellWorkdir(workdir))
      return fail('Windows 工作目录请使用工作区相对路径、带盘符的完整路径或完整 UNC 共享路径')
    const execution = await readExecutionMode?.().catch(() => null)
    if (readExecutionMode && !execution) return fail('无法读取当前会话的 Shell 执行模式')
    const system = execution?.mode === 'local'
    // 本机模式的绝对目录由用户授权覆盖。只有默认或相对目录需要解析会话工作区。
    const deletion = parseDesktopTrashCommand(input.command)
    if (input.background && deletion.kind === 'trash') return fail('移入废纸篓请使用同步 Shell')
    const workspace = system && isAbsolute(workdir) && deletion.kind !== 'trash' ? undefined : readSharedWorkspace
    const sharedRoot = await workspace?.().catch(() => null)
    if (workspace && !sharedRoot) return fail('会话绑定的工作区已失效')
    const workspacePath = sharedRoot ? await realpath(sharedRoot.path).catch(() => undefined) : undefined
    if (sharedRoot && !workspacePath) return fail('会话绑定的工作区已失效')
    if (!workspacePath && !isAbsolute(workdir) && workdir !== '.') return fail('相对工作目录需要先绑定会话工作区')
    if (system && !workspacePath && !isAbsolute(workdir)) return fail('本机执行缺少可用的会话工作区')
    const directory = workspacePath || isAbsolute(workdir)
      ? await realpath(resolve(workspacePath ?? '.', workdir)).catch(() => undefined)
      : undefined
    if ((workspacePath || isAbsolute(workdir)) && (!directory || !(await stat(directory).catch(() => null))?.isDirectory()))
      return fail('工作目录无效')
    const fromRoot = workspacePath && directory ? relative(workspacePath, directory) : undefined
    const inWorkspace = fromRoot !== undefined && fromRoot !== '..' && !fromRoot.startsWith(`..${sep}`) && !isAbsolute(fromRoot)
    if (!system && directory && !inWorkspace) return fail('隔离模式的工作目录必须位于当前会话工作区内')
    const hostCwd = system ? directory : undefined
    const isolatedWorkspace = !sharedRoot && !system && scope.resolution === null && isIsolatedWorkspaceWrite(input.command, workdir, '.')
    const decision = evaluateSandboxShell(input.command, {
      adminEnabled: true, userEnabled: access.shellEnabled, sandboxEnabled: true,
      sandboxReady: system || (diagnostics.supported && diagnostics.methods.includes(platform.method)),
      sessionOwned: true, workspaceValid: true, filesystemAuthorizationAvailable: true,
      fullUserSandboxWrite: false, adminDangerousEnabled: true, userDangerousEnabled: access.dangerousEnabled || deletion.kind === 'trash',
    }, { isolatedWorkspaceWrite: isolatedWorkspace })
    if (!decision.allowed) return fail(decision.reason)
    let trash: Awaited<ReturnType<typeof desktopTrashTarget>>[] | undefined
    const trashCwd = directory
    if (deletion.kind === 'trash' && input.background) return fail('移入废纸篓请使用同步模式')
    if (deletion.kind === 'trash') {
      if (!moveToTrash) return fail('当前执行范围不可移入系统废纸篓')
      if (!trashCwd)
        return fail('未绑定工作区时仅使用临时目录，无法将持久文件移入废纸篓')
      try {
        trash = await Promise.all(deletion.paths.map(path => desktopTrashTarget(path, trashCwd!, workspacePath)))
      } catch {
        return fail('废纸篓目标不存在或超出允许范围')
      }
      if (new Set(trash.map(target => target.path)).size !== trash.length) return fail('废纸篓目标重复')
    }
    const identity = permissionIdentity ?? scope.identity
    const shellVersion = digest([platform.id, access.shellEnabled, access.dangerousEnabled, execution ?? null])
    const permitsLocal = () => access.automaticMode || localShellGrants.permits(identity, shellVersion)
    const stillAuthorized = async () => digest(access) === digest(await readAccess(scope))
      && (!workspace || digest(await workspace().catch(() => null)) === digest(sharedRoot))
      && digest(await readExecutionMode?.().catch(() => null) ?? null) === digest(execution ?? null)
    const systemMode = () => actionApprovalMode(
      permitsLocal() ? 'never' : 'ask',
      true, scope.resolution !== null,
    )
    const plan = sandboxExecutionPlan(decision, {
      automatic: access.automaticMode, temporaryWrite: isolatedWorkspace, hasResolution: scope.resolution !== null,
    })
    const mode = trash ? actionApprovalMode(access.automaticMode ? 'never' : 'ask', true, scope.resolution !== null)
      : system ? systemMode() : plan.mode
    if (mode === 'stale') return fail('命令确认对应的权限已变化')
    const targetsDigest = digest(trash ?? (sharedRoot ? [directory, sharedRoot.identity] : hostCwd ?? 'desktop-shell-temporary-directory'))
    const snapshot = {
      targetIds: {},
      targetsDigest: trash ? targetsDigest : `${system ? 'host' : 'sandbox'}:${targetsDigest}`,
      versionsDigest: shellVersion,
    }
    const argsDigest = digest(input)
    if (mode === 'request') {
      const prepared = await confirmation.gate.prepare(call, scope, argsDigest, snapshot).catch(() => null)
      scope.signal.throwIfAborted()
      return prepared?.ok ? { kind: 'waiting', interaction: prepared.value } : fail('无法申请 Shell 执行确认')
    }
    const verification = mode === 'verify' ? await confirmation.gate.verify(call, scope, argsDigest, snapshot).catch(() => null) : null
    scope.signal.throwIfAborted()
    if (mode === 'verify' && !verification?.ok) return fail('Shell 执行确认无效或已过期')
    const confirmed = verification?.ok ? verification.value : null

    if (trash && trashCwd && moveToTrash) {
      if (!await stillAuthorized()) return fail('Shell 执行权限已变化')
      if (confirmed && !await db.transaction().execute(tx => confirmation.claim(tx, confirmed, scope.signal)))
        return fail('废纸篓确认已使用或已失效')
      const moved: string[] = []
      const failed: string[] = []
      for (const target of trash) {
        if (scope.signal.aborted) break
        try {
          await moveToTrash(target, trashCwd, workspacePath, scope.signal)
          moved.push(target.path)
        } catch {
          failed.push(target.path)
        }
      }
      return { kind: 'completed', successful: moved.length === trash.length, executed: true, mutated: moved.length > 0,
        value: {
          status: scope.signal.aborted ? 'cancelled' : failed.length === 0 ? 'success' : moved.length ? 'partial' : 'error',
          summary: scope.signal.aborted ? '操作已取消' : failed.length === 0 ? '已移入系统废纸篓'
            : moved.length ? '部分目标已移入系统废纸篓，其余目标未移入' : '系统未能将目标移入废纸篓',
          movedToTrash: moved, failed, cancelled: scope.signal.aborted,
        } }
    }

    const dispatch = (execute: (signal: AbortSignal, seconds: number) => Promise<ToolResult>) => {
      if (!input.background || !background) return execute(scope.signal,input.timeout)
      scope.signal.throwIfAborted()
      return background.launch(scope.identity,call.id,input,system ? 'system':'sandbox',async (signal,seconds) => {
        const check = async () => !!currentAccess && digest(await currentAccess(scope.identity, signal)) === digest(access)
          && (!workspace || digest(await workspace()) === digest(sharedRoot))
          && digest(await readExecutionMode?.() ?? null) === digest(execution ?? null)
        if (!await check()) return fail('Shell 执行权限已变化')
        const result = await runWhileAuthorized(check,live => execute(live,seconds),signal)
        return result.authorized ? result.value : fail('Shell 执行权限已变化')
      })
    }
    if (hostCwd) {
      if (!await stillAuthorized()) return fail('Shell 执行权限已变化')
      if (confirmed) {
        if (!await db.transaction().execute(tx => confirmation.claim(tx, confirmed, scope.signal)))
          return fail('Shell 确认已使用或已失效')
        localShellGrants.approve(identity, shellVersion)
      } else if (!permitsLocal()) {
        return fail('宿主机 Shell 授权已过期')
      }
      return dispatch(async (live, seconds) => {
        const value = await executeDesktopHostShell(input.command, hostCwd, seconds, input.max_output_chars, live)
        const started = value.error_code !== 'shell_spawn_failed'
        return { kind: 'completed', successful: value.ok, executed: started, mutated: started, value }
      })
    }

    const backend = await platform.createExecutor().catch(() => null)
    if (!backend) return fail('桌面原生隔离不可用')
    if (!await stillAuthorized()) return fail('Shell 执行权限已变化')
    if (confirmed && !await db.transaction().execute(tx => confirmation.claim(tx, confirmed, scope.signal)))
      return fail('Shell 确认已使用或已失效')
    return dispatch(async (live, seconds) => {
      const cwd = directory ?? await mkdtemp(join(await realpath(tmpdir()), 'gugu-agent-shell-'))
      try {
        return await executeDesktopSandboxShell({ ...input, timeout: seconds }, {
          backend, platform, cwd, root: workspacePath ?? cwd, displayCwd: fromRoot || '.',
          writable: plan.writable, destructive: decision.needsConfirmation,
          confirmed: Boolean(confirmed) || access.automaticMode,
          requestId: confirmed?.operationId, signal: live, persistent: Boolean(sharedRoot),
        })
      } finally {
        if (!sharedRoot) await rm(cwd, { recursive: true, force: true }).catch(() => {})
      }
    })
  }, '从当前会话工作区执行命令。省略 workdir 使用工作区根目录，指定 workdir 只会改变命令起始目录。'
    + '读取用户指定的绝对路径时，直接在命令中使用该路径。执行范围由当前会话决定，普通模式下本机执行首次需要用户确认，授权可在当前会话复用 30 分钟；自动批准模式跳过确认。'
    + '隔离模式下工作目录必须位于工作区内，且网络受限。未绑定工作区时隔离执行的临时目录在本次调用后销毁，跨调用保存请使用已绑定工作区。独立的删除命令按废纸篓规则处理。'
    + (process.platform === 'win32' ? ' Windows 本机执行使用 PowerShell，隔离执行使用 CMD。' : ''), !!background)
}


type DesktopSandboxPlatform = NonNullable<ReturnType<typeof desktopShellPlatform>>

async function executeDesktopSandboxShell(input: Pick<DesktopShellInput, 'command' | 'timeout' | 'max_output_chars'>, options: {
  backend: NonNullable<Awaited<ReturnType<DesktopSandboxPlatform['createExecutor']>>>
  platform: DesktopSandboxPlatform
  cwd: string
  root: string
  displayCwd: string
  writable: boolean
  destructive: boolean
  confirmed: boolean
  requestId?: string
  signal: AbortSignal
  persistent: boolean
}): Promise<ToolResult> {
  const { backend, platform, cwd, root, writable, signal } = options
  if (process.platform === 'win32' && /(?:^|[;\r\n]\s*|&&?\s*|\|\s*)(?:Write-Output|Get-Location|Get-Date|Get-CimInstance|Get-ChildItem|Get-Content|Set-Location)\b/i.test(input.command.trim())) {
    return { kind: 'completed', successful: false, executed: false, mutated: false, value: {
      error: '当前 Windows 隔离环境使用 CMD。请使用 CMD 语法（例如 echo sandbox-ok）。PowerShell 由本机执行模式提供，指定 workdir 不会切换执行模式。',
      error_code: 'sandbox_shell_syntax', scope: 'sandbox',
    } }
  }
  const request = {
    id: options.requestId ?? randomUUID(),
    command: platform.command(input.command),
    cwd,
    timeoutMs: Math.ceil(input.timeout * 1000),
    destructive: options.destructive,
  }
  try {
    const result = await new Executor([backend]).execute(request, {
      requestId: request.id, backend: backend.id, command: request.command, cwd,
      backgroundShell: Boolean(shellActivity.getStore()),
      confirmed: options.confirmed,
      readonlyPaths: writable ? [] : [root], readwritePaths: writable ? [root] : [], environment: {},
      timeoutMs: request.timeoutMs, maxOutputBytes: input.max_output_chars * 4,
    }, signal)
    const successful = result.exitCode === 0 && !result.timedOut
    return { kind: 'completed', successful, executed: true, mutated: options.persistent && writable, value: {
      ok: successful, stdout: result.stdout.slice(0, input.max_output_chars),
      stderr: result.stderr.slice(0, input.max_output_chars), exit_code: result.exitCode,
      timed_out: result.timedOut, truncated: !!result.truncated || result.stdout.length > input.max_output_chars || result.stderr.length > input.max_output_chars, cwd: options.displayCwd, scope: 'sandbox', network_access: 'none',
      workspace_persistence: options.persistent ? '工作区内的写入可持久保存' : '临时目录，调用结束后清理',
    } }
  } catch (error) {
    if (!(error instanceof ExecutionError)) throw error
    return { kind: 'completed', successful: false, executed: true, mutated: false,
      value: { error: error.message, error_code: error.code, scope: 'sandbox' } }
  }
}

/** 任务端口只接受 Core 已复核的工作区；任何目录解析失败都停止执行。 */
export async function executeDesktopScheduledSandboxShell(input: AgentShellInput, options: {
  root: string
  writable: boolean
  signal: AbortSignal
  assertAuthorized(): Promise<void>
}): Promise<ToolResult> {
  const fail = (error: string): ToolResult => ({
    kind: 'completed', successful: false, executed: false, mutated: false, value: { error },
  })
  if (input.scope !== 'sandbox' || isAbsolute(input.cwd) || /[\p{Cc}\p{Cf}]/u.test(input.cwd))
    return fail('定时任务只接受工作区内的相对工作目录')
  const root = await realpath(options.root).catch(() => null)
  const cwd = root && await realpath(resolve(root, input.cwd)).catch(() => null)
  if (!root || !cwd || !(await stat(cwd).catch(() => null))?.isDirectory())
    return fail('定时任务的工作目录不可用')
  const displayCwd = relative(root, cwd)
  if (displayCwd === '..' || displayCwd.startsWith(`..${sep}`) || isAbsolute(displayCwd))
    return fail('定时任务的工作目录超出授权工作区')
  const platform = desktopShellPlatform()
  const backend = await platform?.createExecutor().catch(() => null)
  if (!platform || !backend) return fail('桌面原生隔离不可用')
  await options.assertAuthorized()
  options.signal.throwIfAborted()
  return executeDesktopSandboxShell(input, {
    backend, platform, cwd, root, displayCwd: displayCwd || '.', persistent: true,
    writable: options.writable, destructive: options.writable, confirmed: options.writable, signal: options.signal,
  })
}
