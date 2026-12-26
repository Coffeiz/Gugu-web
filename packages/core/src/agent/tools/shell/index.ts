import { z } from 'zod'
import { isShellSteeringInterrupt } from '../../run/cancellation.js'
import { MAX_SHELL_DESCRIPTION_LENGTH, shellOperationDescription } from '../../shell-activity.js'
import { backgroundTimeout, syncTimeout, validBackgroundTimeout } from './limits.js'
import type { ToolCall, ToolResult } from '../../models.js'
import type { ToolDefinition, ToolScope } from '../contracts.js'

const shellInput = z.object({
  background: z.boolean().optional(),
  command: z.string().trim().min(1).max(16_384).refine(value => !value.includes('\0')),
  description: z.string().refine(value => Boolean(shellOperationDescription({ description: value }))).transform(value => value.trim()).optional(),
  cwd: z.string().max(4096).default('.'),
  timeout: z.number().min(syncTimeout.minimum).max(backgroundTimeout.maximum).optional(),
  max_output_chars: z.number().int().min(1).max(120_000).default(12_000),
  scope: z.enum(['sandbox', 'system']).default('sandbox'),
}).strict()

const outputDirectory = z.string().max(100).regex(/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u)
type Timed<Input> = Input & { timeout: number }
export type AgentShellInput = Timed<z.output<typeof shellInput>> & { output_dir?: string | undefined }
export type AgentShellPort = (input: AgentShellInput, scope: ToolScope, call: ToolCall) => Promise<ToolResult>

const readOnlyGuidance = '每次调用请在 description 中用用户的语言写一句简短的操作目的，例如「检查项目目录」。不要写实际命令、完整路径或敏感信息。工具分别返回 stdout 和 stderr。只读环境检查请直接查询，省略 2>/dev/null 和 2>&1，避免重定向触发不必要的确认。可将相关的只读查询合并在一次调用中。按实际回执汇报，避免对沙盒不允许的读取反复换写法重试。'

type ShellPort<Input> = (input: Input, scope: ToolScope, call: ToolCall) => Promise<ToolResult>

const desktopShellInput = shellInput.omit({ cwd: true, scope: true }).extend({ workdir: shellInput.shape.cwd })
export type DesktopShellInput = Timed<z.output<typeof desktopShellInput>>

/** Host 必须校验可信执行范围和单次确认。模型只提供命令参数。 */
export function createAgentShellTool(execute: AgentShellPort, description?: string, exposeScope = true, exposeOutput = false, supportsBackground = false): ToolDefinition {
  const inputSchema = exposeScope ? shellInput : shellInput.omit({ scope: true }).extend({
    scope: z.literal('sandbox').default('sandbox'),
  })
  return defineShell(exposeOutput ? inputSchema.extend({ output_dir: outputDirectory.optional() }) : inputSchema, execute,
    description ?? '默认在隔离沙盒执行，目录使用沙盒内路径。独立工作目录允许普通写入和输出重定向；写入文件库或真实项目仍受原有权限和确认限制。显式 system 使用 Web Host 服务账号权限，需要管理员和用户双侧开启；危险命令在普通模式下逐次确认，自动模式下可跳过操作确认。',
    { cwd: { type: 'string', maxLength: 4096, default: '.' },
      ...(exposeOutput ? { output_dir: { type: 'string' as const, maxLength: 100,
        description: '沙盒产物目录。指定 cwd 内不存在的单层目录名，创建后在其中运行脚本，生成的文件跨调用保留。仅此新目录可写。' } } : {}) },
    exposeScope, supportsBackground,
  )
}

export function createDesktopAgentShellTool(execute: ShellPort<DesktopShellInput>, description: string, supportsBackground = false): ToolDefinition {
  return defineShell(desktopShellInput, execute, description, {
    workdir: { type: 'string', maxLength: 4096, description: '可选。指定命令的起始目录；省略时使用当前会话工作区。读取指定绝对路径时无需填写。' },
  }, false, supportsBackground)
}

function defineShell<Input extends { background?: boolean | undefined; timeout?: number | undefined }>(
  schema: z.ZodType<Input>, execute: ShellPort<Timed<Input>>, description: string,
  directory: Record<string, { type: 'string'; maxLength: number; description?: string; default?: string }>,
  exposeScope: boolean,
  background = false,
): ToolDefinition {
  // 统一在工具入口确定生效时限，让确认、前台执行与后台持久化使用同一值。
  const validated = schema.transform((args, ctx) => {
    if (args.background && !background) {
      ctx.addIssue({ code: 'custom', message: '当前会话不支持后台 Shell，请改用同步调用' })
      return z.NEVER
    }
    const policy = args.background ? backgroundTimeout : syncTimeout
    const timeout = args.timeout ?? policy.default
    if (args.background ? !validBackgroundTimeout(timeout) : timeout > syncTimeout.maximum) {
      ctx.addIssue({ code: 'custom', path: ['timeout'], message: args.background
        ? `后台任务的时限须为 ${policy.minimum} 至 ${policy.maximum} 之间的整数秒`
        : `同步调用最长为 ${policy.maximum} 秒` })
      return z.NEVER
    }
    return { ...args, timeout }
  })
  const syncHint = `同步命令默认 ${syncTimeout.default} 秒，最长 ${syncTimeout.maximum} 秒。`
  return {
    definition: { name: 'shell', schema: { type: 'function', function: {
      name: 'shell', description: description + readOnlyGuidance,
      parameters: { type: 'object', additionalProperties: false, required: ['command'], properties: {
        command: { type: 'string', minLength: 1, maxLength: 16_384 },
        description: { type: 'string', minLength: 1, maxLength: MAX_SHELL_DESCRIPTION_LENGTH, description: '用用户的语言简短说明本次操作的目的。只写一行，不写命令、完整路径、凭据或其他敏感信息。' },
        ...directory,
        ...(background ? {
          background: { type:'boolean', description:'长任务设为 true，立即返回 task_id。用 background_task 查询，等待完成用 agent_wait({})，不要重复执行。' },
        } : {}),
        timeout: {
          type: 'number', minimum: syncTimeout.minimum,
          maximum: background ? backgroundTimeout.maximum : syncTimeout.maximum,
          description: background
            ? syncHint + `后台任务限整数秒，默认 ${backgroundTimeout.default} 秒，最长 ${backgroundTimeout.maximum} 秒。超时后终止任务。`
            : syncHint,
        },
        max_output_chars: { type: 'integer', minimum: 1, maximum: 120_000, default: 12_000 },
        ...(exposeScope ? { scope: { type: 'string', enum: ['sandbox', 'system'], default: 'sandbox' } } : {}),
      } },
    } } },
    effect: 'write',
    destructive: true,
    requiresInteraction: true,
    confirmationReplay: true,
    validate: input => validated.safeParse(input),
    async execute(input, scope, call) {
      try {
        return await execute(validated.parse(input), scope, call)
      } catch (error) {
        // 注册层将写工具异常视为结果未知。这里只确认宿主明确回报的引导中断。
        if (!isShellSteeringInterrupt(scope.signal, error)) throw error
        return { kind: 'completed', successful: false, mutated: true, executed: true,
          value: { status: 'cancelled', summary: '已按引导中断前台命令，继续前请核对已产生的更改。' } }
      }
    },
  }
}
