import { numberedContent, physicalLines } from '../../shared/physical-lines.js'
import type { CanonicalMessage, Json } from '../models.js'
import { canonicalAgentToolName, filterConfiguredAgentTools } from '../tools/configuration.js'

type Fields = Record<string, Json>
function object(value: Json | undefined): Fields | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function noteDetail(value: Json): Json {
  const row = object(value)
  if (!row || typeof row.content_md !== 'string' || !row.content_md) return value
  const { content_plain, preview, ...detail } = row
  return detail
}

// 旧会话的任务回执可能包含内部计时快照。只处理回执字段，保留命令输出和日志原文。
function shellReceipt(fields: Fields): Fields {
  const { run_id, tool_call_id, max_runtime_seconds, idle_timeout_seconds, ...task } = fields
  return task
}

// 按工具和明确的路径裁剪。批量子项、外部工具和业务正文中的同名字段有独立含义。
function visibleFields(name: string, fields: Fields, failed: boolean, outcome: string): Fields {
  const result = name === 'shell' || name === 'background_task' ? shellReceipt(fields) : { ...fields }
  if (result.success === !failed) delete result.success
  if (result.ok === !failed) delete result.ok
  if (result.status === outcome) delete result.status
  if (result.pending === true && outcome === 'waiting') {
    delete result.pending
    delete result.interaction_id
  }
  if (result.error) {
    if (result.tool === name) delete result.tool
    delete result._schema_recovery
  }
  if (name === 'use_skill') delete result._capability_usage
  if (name === 'shell') {
    delete result.scope
    delete result.network_access
  }
  if (name === 'background_task' && Array.isArray(result.items)) {
    result.items = result.items.map(item => {
      const row = object(item)
      return row ? shellReceipt(row) : item
    })
  }
  if (name === 'create_project' && Array.isArray(result.stage_details) && Array.isArray(result.stages)) {
    const stages = result.stages
    if (stages.length === result.stage_details.length && result.stage_details.every((item, i) => object(item)?.label === stages[i]))
      delete result.stages
  }
  if (name === 'note_get') {
    const node = object(result.node)
    if (node && typeof node.content_md === 'string') {
      // 旧历史可能同时保存了旧版行号视图，始终以原文生成唯一的展示正文。
      const { content_md, numbered_content, content_plain, preview, ...metadata } = node
      result.node = { ...metadata, content: numberedContent(physicalLines(content_md)) }
    }
  }
  if (['note_create', 'note_update', 'note_restore'].includes(name) && result.note) result.note = noteDetail(result.note)
  if (name === 'note_search' && Array.isArray(result.matches)) result.matches = result.matches.map(noteDetail)
  if ((name === 'get_upcoming' || name === 'list_recent_attachments') && Array.isArray(result.items) && result.count === result.items.length)
    delete result.count
  if (name === 'global_search' && typeof result.query === 'string' && Array.isArray(result.queries) && result.queries.includes(result.query))
    delete result.query
  if (name === 'group_context_search' && typeof result.keyword === 'string' && Array.isArray(result.queries) && result.queries.includes(result.keyword))
    delete result.keyword
  if (name === 'list_mail') {
    if (Array.isArray(result.accounts) && !result.accounts.length) delete result.accounts
    else if (Array.isArray(result.accounts) && Array.isArray(result.items) && !result.items.length) delete result.items
    if (Array.isArray(result.unavailable_accounts) && !result.unavailable_accounts.length) delete result.unavailable_accounts
    if (result.marked_read === 0) delete result.marked_read
    if (result.mark_read_failed === 0) delete result.mark_read_failed
  }
  return result
}

// 在显式栈上展开外部对象，限制缩进，避免异常嵌套耗尽调用栈或放大输出。
function render(root: Json, label: string, lines: string[]): void {
  const stack = [{ value: root, label, depth: 0 }]
  while (stack.length) {
    const { value, label, depth } = stack.pop()!
    const prefix = label ? '  '.repeat(Math.min(depth, 16)) + label : ''
    if (value === null || typeof value !== 'object') {
      scalar(value, prefix, lines)
      continue
    }
    const entries = Object.entries(value)
    if (!entries.length && prefix) lines.push(prefix + (Array.isArray(value) ? '[]' : '{}'))
    if (entries.length && prefix) lines.push(prefix)
    for (let i = entries.length - 1; i >= 0; i--) {
      const [key, field] = entries[i]!
      const name = Array.isArray(value) ? String(i + 1) : key.replace(/[\[\]\r\n]/gu, encodeURIComponent)
      stack.push({ value: field, label: '[' + name + ']', depth: label ? depth + 1 : depth })
    }
  }
}

function scalar(value: Json, prefix: string, lines: string[]): void {
  if (typeof value === 'string' && (/[\r\n]/u.test(value) || /\[(stdout|stderr)\]$/u.test(prefix) && value)) {
    let width = 3
    for (const match of value.matchAll(/`+/gu)) width = Math.max(width, match[0].length + 1)
    const fence = '`'.repeat(width)
    lines.push(prefix, fence, value + (value.endsWith('\n') ? '' : '\n') + fence)
    return
  }
  lines.push(prefix + (value === '' ? '""' : String(value)))
}

function projectText(name: string, content: Json, isError: boolean) {
  name = canonicalAgentToolName(name)
  const builtin = !name.startsWith('mcp_') && filterConfiguredAgentTools([name]).length > 0
  let value = content
  if (typeof content === 'string') {
    try {
      value = JSON.parse(content) as Json
      // 旧联系人错误在写入历史前曾多序列化一次。
      if (isError && (name === 'create_contact' || name === 'update_contact') && typeof value === 'string' && value.startsWith('{"error"'))
        value = JSON.parse(value) as Json
    } catch { /* 纯文本原样作为字段值 */ }
  }
  const fields = object(value)
  const failed = isError || !!fields?.error || (builtin && (fields?.ok === false || fields?.success === false))
  const state = builtin && fields?.pending === true ? 'waiting' : fields?.status
  const outcome = typeof state === 'string' && ['partial', 'unknown', 'cancelled', 'waiting', 'deferred'].includes(state)
    ? state : failed ? 'error' : 'success'
  const lines = ['[tool_result]' + name + ' · ' + outcome]
  const visible = fields && builtin ? visibleFields(name, fields, failed, outcome) : value
  render(visible, fields ? '' : Array.isArray(value) ? '[items]' : '[value]', lines)
  return { content: lines.join('\n'), ...(failed ? { is_error: true } : {}) }
}

export function formatToolResult(name: string, content: string, isError: boolean): string {
  return projectText(name, content, isError).content
}

/** 只改变模型投影中的文本，保留历史 JSON、原生媒体块和工具调用关联。 */
export function formatToolResults(messages: readonly CanonicalMessage[]): CanonicalMessage[] {
  const names = new Map<string, string>()
  return messages.map(message => {
    if (message.role === 'tool' && typeof message.content === 'string') {
      const name = message.tool_name ?? message.name ?? names.get(String(message.tool_call_id))
      return { ...message, ...projectText(String(name ?? 'tool'), message.content, message.is_error === true) }
    }
    if (!Array.isArray(message.content)) return message
    return { ...message, content: message.content.map(value => {
      const block = object(value)
      if (!block) return value
      if ((block.type === 'tool_call' || block.type === 'tool_use') && typeof block.id === 'string' && typeof block.name === 'string')
        names.set(block.id, block.name)
      if (block.type !== 'tool_result') return value
      const name = typeof block.tool_name === 'string' ? block.tool_name : names.get(String(block.tool_call_id ?? block.tool_use_id))
      if (!Array.isArray(block.content)) return { ...block, ...projectText(name ?? 'tool', block.content ?? '', block.is_error === true) }
      // 媒体引用由宿主重新授权和还原，只为文字说明添加字段标记。
      return { ...block, content: block.content.map(item => {
        const part = object(item)
        if (part?.type !== 'text' || typeof part.text !== 'string') return item
        return { ...part, text: projectText(name ?? 'tool', { text: part.text }, block.is_error === true).content }
      }) }
    }) }
  })
}
