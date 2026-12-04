// 聊天输入富文本 ⇄ 文本 的序列化。
// 必须递归：粘贴外部富文本常带深层嵌套（bulletList → listItem → blockquote → …），
// 只遍历两层会把嵌套内容整个丢掉——用户看得见内容、发送却成了空串且被静默吞掉。
// 2026-09-08 起行内标记/块级结构序列化成 markdown 语法（**加粗**、`代码`、- 列表、
// ``` 围栏……），气泡端 renderChatMd 再渲染回来；之前标记在这里被丢成纯文本，
// 输入框里排好的加粗发出去就没了。mindRef 保持聊天口径 @label（笔记存储用的
// [[type:id|label]] 语法不进聊天文本）。输入框本体不做 md 渲染，保持富文本编辑。
import type { MindDocNode } from '@/composables/mind/useMindEditor'
import { chatUi } from '@/i18n/sections/agent/chat'
import { wrapMd } from '@/composables/mind/useMindEditor'

function inlineToChatMd(nodes: MindDocNode[] = []): string {
  return nodes.map(n => {
    if (n.type === 'mindRef') return `@${n.attrs?.label ?? ''}`
    if (n.type === 'hardBreak') return '\n'
    return wrapMd(n.text ?? '', n.marks)
  }).join('')
}

function renderBlocks(nodes: MindDocNode[], indent = ''): string[] {
  const out: string[] = []
  for (const [index, node] of nodes.entries()) {
    const type = node.type ?? ''
    if (type === 'heading') {
      out.push(indent + '# ' + inlineToChatMd(node.content))
    } else if (type === 'codeBlock') {
      // 代码块内容是纯文本（TipTap 禁止代码块内套行内标记），不走 inlineToChatMd
      const code = (node.content ?? []).map(n => n.text ?? '').join('')
      const lang = node.attrs?.language ?? ''
      out.push(indent + '```' + lang)
      for (const line of code.split('\n')) out.push(indent + line)
      out.push(indent + '```')
    } else if (type === 'blockquote' || type === 'messageQuote') {
      if (type === 'messageQuote') {
        out.push(indent + '> ' + String(node.attrs?.label ?? ''))
        for (const line of String(node.attrs?.excerpt ?? '').split(/\r?\n/)) out.push(indent + '> ' + line)
      }
      for (const p of node.content ?? []) {
        for (const line of inlineToChatMd(p.content).split('\n')) out.push(indent + '> ' + line)
      }
      // 空行结束引用，避免 Markdown 把下一段回复当成引用续行。
      const next = nodes[index + 1]
      if (next && (next.type !== 'paragraph' || next.content?.length)) out.push('')
    } else if (type === 'bulletList') {
      for (const item of node.content ?? []) {
        // 条目自身不带缩进；续行由列表层补缩进，嵌套列表/多段落才能正确嵌进条目下
        const body = renderBlocks(item.content ?? [])
        out.push(indent + '- ' + (body.shift() ?? ''))
        for (const line of body) out.push(indent + '  ' + line)
      }
    } else if (type === 'orderedList') {
      let index = 0
      for (const item of node.content ?? []) {
        index++
        const body = renderBlocks(item.content ?? [])
        out.push(indent + `${index}. ` + (body.shift() ?? ''))
        for (const line of body) out.push(indent + '   ' + line)
      }
    } else if (type === 'taskList') {
      for (const item of node.content ?? []) {
        const body = renderBlocks(item.content ?? [])
        const box = item.attrs?.checked ? 'x' : ' '
        out.push(indent + `- [${box}] ` + (body.shift() ?? ''))
        for (const line of body) out.push(indent + '  ' + line)
      }
    } else if (type === 'horizontalRule') {
      out.push(indent + '---')
    } else if (type === 'hardBreak') {
      out.push('')
    } else {
      // paragraph 及行内兜底；空段落是用户专门敲的空行，要保留成空行
      out.push(indent + inlineToChatMd(node.content ?? []))
    }
  }
  return out
}

export function chatTextFromDoc(doc: MindDocNode | null | undefined): string {
  return doc?.content ? renderBlocks(doc.content).join('\n') : ''
}

const messageQuoteLabels = new Set<string>(Object.values(chatUi).flatMap(messages => [messages.quotedGugu, messages.quotedSelf]))

export function isChatMessageQuoteLabel(label: string): boolean {
  return messageQuoteLabels.has(label)
}

/** 从历史消息的 Markdown 中提取点击「引用消息」插入的预览。 */
export function splitChatMessageQuotes(text: string): { body: string; quotes: string[] } {
  const quotes: string[] = []
  const lines = text.split(/\r?\n/)
  const body: string[] = []
  let fence = ''
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (marker) {
      if (!fence) fence = marker
      else if (marker.startsWith(fence) && line.trim() === marker) fence = ''
      body.push(line)
      continue
    }
    if (fence || !line.startsWith('> ') || !isChatMessageQuoteLabel(line.slice(2)) || !lines[index + 1]?.startsWith('> ')) {
      body.push(line)
      continue
    }
    const excerpt: string[] = []
    while (lines[index + 1]?.startsWith('> ') && !isChatMessageQuoteLabel(lines[index + 1]!.slice(2))) {
      excerpt.push(lines[++index]!.slice(2))
    }
    if (excerpt.length) quotes.push(excerpt.join('\n'))
    else body.push(line)
  }
  return { body: quotes.length ? body.join('\n').trim() : text, quotes }
}
