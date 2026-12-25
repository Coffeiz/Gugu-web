import { askQuestionBatchSchema } from '../../interactions/question-batch.js'
import { z } from 'zod'
import { createHash } from 'node:crypto'
import { rankToolSearch, summarizeTool } from './search-tools.js'
import { stableJson } from '../../context/history/canonical-history.js'
import type { Json, PreparedToolDefinition, RunIdentity } from '../../models.js'
import type { AgentSkillRuntimePorts } from '../../skills/runtime.js'
import { SkillRegistryError } from '../../skills/registry.js'
import type { ToolDefinition } from '../contracts.js'

/** 群自动回复的零参数选择；真正静默由Harness回复门原子提交，不能作为普通工具执行。 */
export function createChooseNoReplyTool(): ToolDefinition {
  const schema = z.object({}).strict()
  return { definition: { name: 'choose_no_reply', schema: { type: 'function', function: {
    name: 'choose_no_reply', description: '选择本轮不回复。可以先阅读上下文；确定不需要回应时单独调用。已经输出正文后不能改为静默。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  } } }, effect: 'read', validate: input => schema.safeParse(input),
  async execute() { return { kind: 'completed', value: { error: '本轮不回复只能由群回复门处理' }, successful: false, mutated: false, executed: false } },
  }
}

const inputSchema = z.object({ id: z.string().regex(/^(?:[SU][1-9][0-9]*|[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)$/u) }).passthrough()

export type UseSkillPorts = AgentSkillRuntimePorts

export interface AskUserAuthorizationPort {
  singleChoiceOnly?: boolean
  allowQuestionBatch?: boolean
  authorization?(identity: RunIdentity, signal: AbortSignal): Promise<'disabled' | 'already_authorized' | 'available'>
}

function toolSchemaEvent(tool: PreparedToolDefinition) {
  return { type: 'tool-schema', tool_name: tool.name, schema_version: 1,
    schema_digest: createHash('sha256').update(stableJson(tool.schema)).digest('hex'), schema: tool.schema }
}

function toolDiscoveryEvents(tools: readonly PreparedToolDefinition[]) {
  return [
    { type: 'tool-discovery', tool_names: tools.map(tool => tool.name) },
    ...tools.map(toolSchemaEvent),
  ]
}

/** 使用真实技能注册器；usage marker 由 Harness 成功合入上下文后再记录摘要。 */
export function createUseSkillTool(ports: AgentSkillRuntimePorts): ToolDefinition {
  return {
    definition: { name: 'use_skill', schema: { type: 'function', function: {
      name: 'use_skill', description: '按技能 ID 读取技能正文。', parameters: {
        type: 'object', properties: { id: { type: 'string', pattern: '^(?:[SU][1-9][0-9]*|[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)$' } }, required: ['id'],
      },
    } } },
    effect: 'read',
    validate(input) { return inputSchema.safeParse(input) },
    async execute(input, scope) {
      const { id } = input as z.infer<typeof inputSchema>
      let loaded
      try { loaded = await ports.skills.load(id, scope.identity, scope.signal) }
      catch (error) {
        scope.signal.throwIfAborted()
        if (!(error instanceof SkillRegistryError) || error.code !== 'unavailable') throw error
        const available = (await ports.skills.catalog(scope.identity)).map(item => item.id).join('、')
        return { kind: 'completed', successful: false, mutated: false,
          value: { error: `技能「${id}」在当前会话中不可用`, available } }
      }
      const origin = await ports.origin(scope.identity, id, scope.signal)
      if ((/^U[1-9][0-9]*$/u.test(id) && origin.source !== 'user') || (/^S[1-9][0-9]*$/u.test(id) && origin.source !== 'builtin')
        || (origin.source === 'user' && !origin.ownerFingerprint.trim())) throw new Error('技能来源无效')
      // 元数据/上下文查询也可能等待；发布正文前重新校验技能当前可见性。
      const visible = await ports.skills.catalog(scope.identity)
      scope.signal.throwIfAborted()
      const skill = visible.find(item => item.id === id)
      if (!skill) throw new SkillRegistryError('unavailable')
      const definitions = skill.related_tools?.length && scope.discoverRelatedTools
        ? await scope.discoverRelatedTools({ names: skill.related_tools }) : []
      const latest = definitions.length > 0 ? (await ports.skills.catalog(scope.identity)).find(item => item.id === id) : skill
      if (!latest) throw new SkillRegistryError('unavailable')
      scope.signal.throwIfAborted()
      const related = new Set(latest.related_tools ?? [])
      const schemas = definitions.filter(tool => related.has(tool.name))
      const availableRelatedTools = schemas.map(tool => tool.name)
      const canonicalEvents = schemas.length > 0 ? [
        { type: 'skill-schema', skill_name: latest.key ?? id, tool_names: availableRelatedTools },
        ...schemas.map(toolSchemaEvent),
      ] : undefined
      // 仅返回当前会话实际可用的关联工具名，不泄漏未授权或已撤权的工具名称。
      const relatedToolHint = scope.discoverRelatedTools && latest.related_tools?.length
        ? { available_related_tools: availableRelatedTools }
        : {}
      const previous = scope.loadedSkills?.[latest.key ?? id]
      if (previous?.digest === loaded.contentDigest && previous.source === origin.source
        && (origin.source === 'builtin' || previous.ownerFingerprint === origin.ownerFingerprint)) return { kind: 'completed', successful: true, mutated: false, value: {
        skill_id: id, ...(latest.key ? { skill_key: latest.key } : {}), ...(latest.path ? { path: latest.path } : {}), skill_name: loaded.name, already_loaded: true,
        ...relatedToolHint,
        message: `技能「${loaded.name}」的正文已在当前上下文中，无需重复加载。`,
      }, ...(canonicalEvents ? { canonicalEvents } : {}) }
      return { kind: 'completed', successful: true, mutated: false, value: {
        skill_id: id, ...(latest.key ? { skill_key: latest.key } : {}), ...(latest.path ? { path: latest.path } : {}), skill_name: loaded.name, content: loaded.content,
        ...relatedToolHint,
        _capability_usage: { kind: 'skill', id, loaded: true, content_digest: loaded.contentDigest,
          ...(origin.source === 'user' ? { source: 'user', owner_fingerprint: origin.ownerFingerprint }
            : latest.key ? { source: 'builtin', skill_key: latest.key } : {}) },
      }, ...(canonicalEvents ? { canonicalEvents } : {}) }
    },
  }
}

/** 查询能力用途或按名称读取 Schema，只使用当前运行能发现的定义。 */
export function createSearchToolsTool(capabilities: (identity: RunIdentity) => Promise<PreparedToolDefinition[]>): ToolDefinition {
  const query = z.string().trim().min(1).max(200)
  const limit = z.number().int().min(1).max(20).default(10)
  const names = z.array(z.string().trim().min(1).max(80).regex(/^[^*]+$/u)).min(1).max(20)
  const mcp_server = z.string().trim().min(1).max(200).optional()
  const inputSchema = z.union([z.object({ query, limit, mcp_server }).strict(), z.object({ names }).strict()])
  return {
    definition: { name: 'search_tools', schema: { type: 'function', function: {
      name: 'search_tools',
      description: '在当前已授权工具中按用途搜索，或按精确名称读取完整 Schema。查询指定 MCP 时同时传 query 和 mcp_server。query 的 limit 默认 10，最多 20，返回候选及扁平参数摘要，唯一命中时附完整 Schema。已知工具名称、或结果标记 requires_full_schema 时，用 names 查询，一次最多传 20 个名称。',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: { mcp_server: { type: 'string', minLength: 1, maxLength: 200 }, query: z.toJSONSchema(query) as Record<string, Json>, names: z.toJSONSchema(names) as Record<string, Json>, limit: z.toJSONSchema(limit) as Record<string, Json> },
        oneOf: [{ required: ['query'] }, { required: ['names'], not: { anyOf: [{ required: ['limit'] }, { required: ['mcp_server'] }] } }],
      },
    } } },
    effect: 'read',
    strictArrayFields: ['names'],
    validate: input => inputSchema.safeParse(input),
    async execute(input, scope) {
      const request = inputSchema.parse(input)
      const directory = scope.discoverRelatedTools ? await scope.discoverRelatedTools('names' in request ? { names: request.names } : { server: request.mcp_server }) : await capabilities(scope.identity)
      scope.signal.throwIfAborted()
      const available = directory.filter(tool => tool.name !== 'search_tools')
      let matches: PreparedToolDefinition[]
      let rejected: string[] | undefined
      if ('query' in request) {
        matches = rankToolSearch(request.query, available, request.limit)
      } else {
        const byName = new Map(available.map(tool => [tool.name, tool]))
        matches = []
        rejected = []
        for (const name of request.names) {
          const tool = byName.get(name)
          if (tool) {
            matches.push(tool)
            byName.delete(name)
          } else rejected.push(name)
        }
      }
      const includeSchema = rejected !== undefined || matches.length === 1
      const summaries = matches.map(summarizeTool)
      const selection = { results: summaries, ...(rejected ? { rejected } : {}) }
      if (!includeSchema || !matches.length)
        return { kind: 'completed', successful: true, mutated: false, value: selection }
      return {
        kind: 'completed', successful: true, mutated: false,
        value: { ...selection, results: matches.map((tool, index) => ({ ...summaries[index]!, schema: tool.schema })) },
        // 完整定义走已有的 Canonical 事件去重，避免在模型工具结果里重复注入。
        modelValue: { ...selection, schema_in_context: true },
        canonicalEvents: toolDiscoveryEvents(matches),
      }
    },
  }
}

/** 普通问题进入既有交互协调器；沙盒授权由可信授权流程单独提供。 */
export function createAskUserTool(ports?: AskUserAuthorizationPort):ToolDefinition {
  const option=z.object({id:z.string().min(1).max(64),label:z.string().min(1).max(120)}).strict()
  const batch = ports?.allowQuestionBatch !== false
  const kinds: Array<'choice' | 'question' | 'questions'> = batch ? ['choice', 'question', 'questions'] : ['choice', 'question']
  const baseSchema = z.object({
    kind: z.enum(kinds), title: z.string().max(120), body: z.string().max(1000).optional(),
    options: z.array(option).max(8).optional(),
    questions: askQuestionBatchSchema(ports?.singleChoiceOnly).optional(),
  }).strict()
  const questionSchema = ports?.authorization
    ? baseSchema.extend({ authorization: z.literal('user_sandbox').optional() }) : baseSchema
  const schema = (ports?.singleChoiceOnly ? questionSchema : questionSchema.extend({
    selection_mode: z.enum(['single', 'multiple']).optional(),
  })).superRefine((args, ctx) => {
    const invalid = (field: string) => ctx.addIssue({ code: 'custom', path: [field], message: '字段与提问类型不匹配' })
    if (args.kind === 'questions') {
      if (!args.title.trim()) invalid('title')
      if (!args.questions) invalid('questions')
      for (const key of ['body', 'authorization', 'options', 'selection_mode'] as const)
        if (key in args && args[key as keyof typeof args] !== undefined) invalid(key)
    } else {
      if (args.questions !== undefined) invalid('questions')
      if (args.body === undefined) invalid('body')
    }
  })
  const parameters = z.toJSONSchema(schema)
  if (!batch) delete parameters.properties?.questions
  const batchHint = batch ? '一次询问 2 至 5 题时，根级只传 kind: questions、title（整组选题标题，由你概括）和 questions。每题需要 id、title；body、options 和多选设置按题填写。整组答完后一次返回 answers，每题按作答方式返回 option_ids 或 text。' : '当前一次只支持一个问题。请逐题调用，每次收到回答后再问下一题。'
  const selectionHint = ports?.singleChoiceOnly
    ? '选项只支持单选。' : '需要用户勾选多项时使用 selection_mode: multiple，并提供可选项。'
  return {definition:{name:'ask_user',schema:{type:'function',function:{name:'ask_user',description:`向用户提出澄清问题，等待回答后继续。${batchHint}${selectionHint}权限授权和危险操作使用专门的确认流程。`,parameters:parameters as Record<string,import('../../models.js').Json>}}},effect:'read',requiresInteraction:true,strictArrayFields:['options', 'questions'],validate:input=>schema.safeParse(input),
    async execute(input,scope,call){
      const args=input as z.infer<typeof schema>
      if(args.kind !== 'questions' && 'authorization' in args && args.authorization){
        if(!ports?.authorization)return {kind:'completed',successful:false,mutated:false,value:{error:'当前 Host 未提供完整用户沙箱授权能力'}}
        const authorization=await ports.authorization(scope.identity,scope.signal)
        scope.signal.throwIfAborted()
        if(authorization==='disabled')return {kind:'completed',successful:false,mutated:false,value:{error:'完整用户沙箱授权功能当前未开启'}}
        if(authorization==='already_authorized')return {kind:'completed',successful:true,mutated:false,value:{status:'already_authorized',message:'当前会话已获得完整用户沙箱权限。'}}
      }
      const options=args.kind === 'questions' ? [] : args.options??[],ids=options.map(item=>item.id.trim())
      if(('selection_mode' in args && args.selection_mode==='multiple'&&!ids.length) || ids.some(id=>!id||id==='__custom_reply__') || new Set(ids).size!==ids.length || options.some(item=>!item.label.trim()))return {kind:'completed',successful:false,mutated:false,value:{error:'交互选项无效'}}
      const id=createHash('sha256').update(JSON.stringify([scope.identity.ownerId,scope.identity.sessionId,scope.identity.runId,scope.roundId,call.id])).digest('hex')
      return {kind:'waiting',interaction:{id:`question-${id}`,kind:'question',toolCall:call}}
    }}
}
