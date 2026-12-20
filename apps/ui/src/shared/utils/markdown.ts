import { Marked } from 'marked'
import DOMPurify from 'dompurify'
import { escapeHtml } from '@/utils/escapeHtml'

// 通知/轻量场景专用的独立 marked 实例。
// 与 GuguChat 聊天里的全局 marked 配置互不影响（那套带 hljs 代码高亮 + 复制按钮，是聊天专用）。
// 这里只要标准 GFM + 软换行，渲染加粗/斜体/链接/列表/标题/行内代码/引用/表格等完整 markdown。
// 属性值转义：防 title/href 里的引号逃逸出属性、注入新标签。
const _ATTR_ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
function escAttr(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => _ATTR_ESC[c])
}
// 链接协议白名单：只放行 http(s)/mailto/tel/锚点/相对路径；javascript:/data: 等一律丢成空 href。
const _SAFE_HREF = /^(?:https?:|mailto:|tel:|#|\/|\.)/i
function safeHref(href: string): string {
  const h = String(href || '').trim()
  return _SAFE_HREF.test(h) ? h : ''
}

// ── XSS 防护（见 docs/security/代码审查-GPT复审核实版-2026-07-10.md P0）──
function createMarkdownParser(allowHtml: boolean): Marked {
  const parser = new Marked({ breaks: true, gfm: true })

  // 技能等不可信 Markdown 里的 <placeholder> 很容易被识别为未闭合 HTML，
  // DOM 净化时连带移除后面的正文。关闭 HTML 标签 tokenizer 后会按文本转义显示。
  if (!allowHtml) parser.use({ tokenizer: { html: () => undefined, tag: () => undefined } })

  // Mermaid 需要在组件挂载后异步生成 SVG；这里先保留安全的源码占位节点。
  // MarkdownView 会负责调用 mermaid，并继续经过 DOMPurify 清洗生成结果。
  parser.use({
    renderer: {
      code(token) {
        if (String(token.lang || '').trim().toLowerCase() !== 'mermaid') return false
        return `<pre class="md-mermaid-source"><code>${escapeHtml(token.text)}</code></pre>`
      },
    },
  })

  // 链接统一新标签打开 + 安全 rel；href 走协议白名单、title 走属性转义（防属性逃逸注入）。
  parser.use({
    renderer: {
      link(token) {
        const href     = safeHref(token.href)
        const hrefAttr = href ? ` href="${escAttr(href)}"` : ''
        const title    = token.title ? ` title="${escAttr(token.title)}"` : ''
        const text     = this.parser.parseInline(token.tokens)
        return `<a${hrefAttr}${title} target="_blank" rel="noopener noreferrer">${text}</a>`
      },
    },
  })

  return parser
}

const md = createMarkdownParser(true)
const mdWithoutHtml = createMarkdownParser(false)

// 全站唯一 HTML 消毒出口：任何 v-html 前都必经它（marked 直出的、或后端/流式预渲染好的 HTML）。
// DOMPurify 默认即剥离 <script> / on* 事件属性 / javascript: 协议，同时保留标准排版标签、
// hljs 代码高亮的 span.class、代码块复制按钮及其内联 SVG 图标；ADD_ATTR:['target'] 保住链接新标签打开。
export function sanitizeHtml(html: string): string {
  return ensureExternalLinksOpenInNewTab(
    DOMPurify.sanitize(String(html ?? ''), { ADD_ATTR: ['target'] }),
  )
}

function isPreviewImageUrlAllowed(value: string): boolean {
  try {
    const base = new URL(document.baseURI)
    const url = new URL(value, base)
    return url.protocol === 'https:' || url.protocol === 'data:' || url.protocol === 'blob:'
      || (url.protocol === base.protocol && url.host === base.host
        && (url.protocol === 'http:' || url.protocol === 'gugu-desktop:'))
  } catch { return false }
}

function hasAllowedPreviewImageCandidates(srcset: string): boolean {
  // URL 在第一个空白处结束，逗号也可能属于 URL（例如 data: 图片）。
  const candidate = /[\t\n\f\r ,]*([^\t\n\f\r ]+)(?:[\t\n\f\r ]+([^,]*))?/gy
  let pos = 0
  while (pos < srcset.length) {
    candidate.lastIndex = pos
    const match = candidate.exec(srcset)
    if (!match) return /^[\t\n\f\r ,]*$/.test(srcset.slice(pos))
    const url = match[1]!
    if (!isPreviewImageUrlAllowed(url.replace(/,+$/, ''))) return false
    // URL 尾部的逗号已结束此候选，接下来可能是另一个 URL。
    pos = url.endsWith(',') ? pos + match[0].indexOf(url) + url.length : candidate.lastIndex
  }
  return true
}

/** 文件预览跨宿主共用：本地图片与外部 HTTPS 图片均可显示。 */
export function sanitizeMarkdownPreviewHtml(html: string): string {
  const template = document.createElement('template')
  template.innerHTML = sanitizeHtml(html)
  for (const anchor of template.content.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (anchor.getAttribute('href')?.toLowerCase().startsWith('mailto:')) {
      // 复用桌面端的邮件协议入口，保留 Electron 识别所需的目标名称。
      anchor.target = 'gugu-contact-handler'
      anchor.removeAttribute('rel')
    }
  }
  for (const image of template.content.querySelectorAll('img, picture source')) {
    const src = image.getAttribute('src')
    if (src && !isPreviewImageUrlAllowed(src)) image.removeAttribute('src')
    const srcset = image.getAttribute('srcset')
    if (srcset && !hasAllowedPreviewImageCandidates(srcset)) image.removeAttribute('srcset')
  }
  return template.innerHTML
}

// 聊天专用消毒：在通用严格策略之上，**只额外放行 `gugu://` 协议**——咕咕回复里的动作链接
// `[文案](gugu://bind-im/qq)` / `gugu://open-object/file/<路径引用>` 靠它保住 href，由 GuguChat 的
// onChatActionClick 委托严格匹配处理（受控白名单动作）。on*/script/javascript: 仍照样剥。
// URI 白名单 = DOMPurify 默认协议 + gugu（不删默认项，只加一个）。
const _CHAT_URI_REGEXP = /^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|gugu):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
export function sanitizeChatHtml(html: string): string {
  return ensureExternalLinksOpenInNewTab(DOMPurify.sanitize(String(html ?? ''), {
      ADD_ATTR: ['target', 'loading', 'decoding', 'referrerpolicy'],
      ALLOWED_URI_REGEXP: _CHAT_URI_REGEXP,
    }), true)
}

/**
 * 统一 Markdown 生成链接的打开方式。
 * gugu:// 是聊天内部动作链接，由事件委托处理，不能交给浏览器新开标签；
 * 其余链接都在新标签打开，避免用户离开当前工作页面。
 */
function ensureExternalLinksOpenInNewTab(html: string, preserveChatActions = false): string {
  if (typeof document === 'undefined' || !html) return html
  const root = document.createElement('template')
  root.innerHTML = html
  root.content.querySelectorAll<HTMLAnchorElement>('a').forEach((anchor) => {
    const href = (anchor.getAttribute('href') || '').trim()
    if (preserveChatActions && href.toLowerCase().startsWith('gugu:')) {
      anchor.removeAttribute('target')
      anchor.removeAttribute('rel')
      return
    }
    if (preserveChatActions && href) {
      // 与桌面外链打开规则对齐：移除网页地址的用户信息，保留实际主机和路径。
      try {
        const url = new URL(href, document.baseURI)
        if ((url.protocol === 'http:' || url.protocol === 'https:') && (url.username || url.password)) {
          url.username = ''
          url.password = ''
          anchor.setAttribute('href', url.href)
        }
      } catch { /* 其他链接继续沿用消毒后的行为。 */ }
    }
    anchor.setAttribute('target', '_blank')
    anchor.setAttribute('rel', 'noopener noreferrer')
  })
  return root.innerHTML
}

export function renderMarkdown(text: string | null | undefined, options: { allowHtml?: boolean } = {}): string {
  if (!text) return ''
  const parser = options.allowHtml === false ? mdWithoutHtml : md
  return sanitizeHtml(parser.parse(String(text)) as string)
}

export interface MarkdownFrontmatterEntry {
  key: string
  value: string
}

export interface SplitMarkdownFrontmatterResult {
  body: string
  bodyStartLine: number
  entries: MarkdownFrontmatterEntry[]
}

function formatFrontmatterScalar(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'")
  }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return trimmed.slice(1, -1)
    }
  }
  return trimmed
}

function parseFrontmatterEntries(yaml: string): MarkdownFrontmatterEntry[] {
  const lines = yaml.split(/\r\n|\r|\n/)
  const entries: MarkdownFrontmatterEntry[] = []
  const keyLine = /^([A-Za-z0-9_-]+):(?:[ \t]*(.*))?$/

  for (let index = 0; index < lines.length;) {
    const match = keyLine.exec(lines[index])
    if (!match) {
      index++
      continue
    }

    const [, key, rawValue = ''] = match
    const continuation: string[] = []
    let next = index + 1
    while (next < lines.length && !keyLine.test(lines[next])) {
      const line = lines[next]
      if (line.trim() && !/^\s/.test(line)) break
      continuation.push(line)
      next++
    }

    let value = formatFrontmatterScalar(rawValue)
    if (/^[|>][+-]?$/.test(rawValue.trim())) {
      const blockLines = continuation
        .filter(line => line.trim())
        .map(line => line.replace(/^\s+/, ''))
      value = rawValue.trim().startsWith('>') ? blockLines.join(' ') : blockLines.join('\n')
    } else if (!value && continuation.some(line => /^\s+-\s+/.test(line))) {
      value = continuation
        .map(line => /^\s+-\s+(.*)$/.exec(line)?.[1])
        .filter((item): item is string => item !== undefined)
        .map(formatFrontmatterScalar)
        .join(', ')
    } else if (!value && continuation.some(line => line.trim())) {
      value = continuation
        .filter(line => line.trim())
        .map(line => line.trim())
        .join('\n')
    }

    entries.push({ key, value })
    index = next
  }

  return entries
}

/** 拆出标准 YAML frontmatter，供预览显示元数据表格并只渲染 Markdown 正文。 */
export function splitYamlFrontmatter(source: string): SplitMarkdownFrontmatterResult {
  // 开始标记必须位于文件第一行；若整个正则启用 multiline，正文里的 Markdown
  // 分隔线也会被误认为 frontmatter 起点，导致两条 `---` 之间的正文被吞掉。
  const opening = /^(?:\uFEFF)?---[ \t]*\r?\n/.exec(source)
  if (!opening) return { body: source, bodyStartLine: 0, entries: [] }

  const remainder = source.slice(opening[0].length)
  const closing = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(remainder)
  if (!closing) return { body: source, bodyStartLine: 0, entries: [] }

  const end = opening[0].length + closing.index + closing[0].length
  const yaml = remainder.slice(0, closing.index)

  return {
    body: source.slice(end),
    bodyStartLine: source.slice(0, end).split(/\r\n|\r|\n/).length - 1,
    entries: parseFrontmatterEntries(yaml),
  }
}
