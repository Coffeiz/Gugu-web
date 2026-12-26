import { z } from 'zod'
import { isShellSteeringInterrupt } from '../../run/cancellation.js'
import { MAX_SHELL_DESCRIPTION_LENGTH, shellOperationDescription } from '../../shell-activity.js'
import type { ToolCall, ToolResult } from '../../models.js'
import type { ToolDefinition, ToolScope } from '../contracts.js'

const shellTimeout = { minimum: 0.1, maximum: 1800, default: 180 } as const

const shellInput = z.object({
  background: z.boolean().optional(),
  max_runtime_seconds: z.number().int().positive().max(7200).optional(),
  command: z.string().trim().min(1).max(16_384).refine(value => !value.includes('\0')),
  description: z.string().refine(value => Boolean(shellOperationDescription({ description: value }))).transform(value => value.trim()).optional(),
  cwd: z.string().max(4096).default('.'),
  timeout: z.number().min(shellTimeout.minimum).max(shellTimeout.maximum).default(shellTimeout.default),
  max_output_chars: z.number().int().min(1).max(120_000).default(12_000),
  scope: z.enum(['sandbox', 'system']).default('sandbox'),
}).strict()

const outputDirectory = z.string().max(100).regex(/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u)
export type AgentShellInput = z.output<typeof shellInput> & { output_dir?: string | undefined }
export type AgentShellPort = (input: AgentShellInput, scope: ToolScope, call: ToolCall) => Promise<ToolResult>

const readOnlyGuidance = '每次调用请在 description 中用用户的语言写一句简短的操作目的，例如「检查项目目录」。不要写实际命令、完整路径或敏感信息。工具分别返回 stdout 和 stderr。只读环境检查请直接查询，省略 2>/dev/null 和 2>&1，避免重定向触发不必要的确认。可将相关的只读查询合并在一次调用中。按实际回执汇报，避免对沙盒不允许的读取反复换写法重试。'

type ShellPort<Input> = (input: Input, scope: ToolScope, call: ToolCall) => Promise<ToolResult>

const desktopShellInput = shellInput.omit({ cwd: true, scope: true }).extend({ workdir: shellInput.shape.cwd })
export type DesktopShellInput = z.output<typeof desktopShellInput>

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

function defineShell<Input>(schema: z.ZodType<Input>, execute: ShellPort<Input>, description: string,
  directory: Record<string, { type: 'string'; maxLength: number; description?: string; default?: string }>,
  exposeScope: boolean,
  background = false,
): ToolDefinition {
  const validated = schema.refine(value => {
    const args = value as {background?: boolean;max_runtime_seconds?: number}
    return (!args.background || background) && (args.max_runtime_seconds === undefined || args.background === true)
  })
  return {
    definition: { name: 'shell', schema: { type: 'function', function: {
      name: 'shell', description: description + readOnlyGuidance,
      parameters: { type: 'object', additionalProperties: false, required: ['command'], properties: {
        command: { type: 'string', minLength: 1, maxLength: 16_384 },
        description: { type: 'string', minLength: 1, maxLength: MAX_SHELL_DESCRIPTION_LENGTH, description: '用用户的语言简短说明本次操作的目的。只写一行，不写命令、完整路径、凭据或其他敏感信息。' },
        ...directory,
        ...(background ? {
          background: { type:'boolean', description:'长任务设为 true，立即返回 task_id。用 background_task 查询，等待完成用 agent_wait({})，不要重复执行。' },
          max_runtime_seconds: {type:'integer',minimum:1,maximum:7200,description:'仅后台任务可用，默认 3600 秒。后台忽略同步 timeout。'},
        } : {}),
        timeout: { type: 'number', ...shellTimeout },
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
