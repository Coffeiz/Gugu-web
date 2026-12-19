import { droppedFileReferenceIdPattern, fileReferenceIdPattern } from '@gugu/core/file-reference'

/** 笔记 Markdown 的行内引用形状：数字 ID、文件路径引用（含拖拽令牌）和技能目录标识都落在其中。 */
export const MIND_REF_RE = /\[\[([a-z_]+):([\p{L}\p{N}\p{M}\-._~%:/]+)\|([^\]]*)\]\]/u

/** 正则只管形状，类型与 ID 是否合法由这里判定：非数字 ID 只允许文件引用和技能目录标识。 */
export function isMindReferenceToken(type: string, id: string): boolean {
  if (/^\d+$/u.test(id)) return true
  if (type === 'file') return fileReferenceIdPattern.test(id) || droppedFileReferenceIdPattern.test(id)
  if (type === 'skill') return /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u.test(id)
  return false
}

export function mindReferenceLabels(markdown: string): string {
  return markdown.replace(new RegExp(MIND_REF_RE.source, 'gu'), (match, type: string, id: string, label: string) =>
    isMindReferenceToken(type, id) ? label : match)
}

/** 摘要仅显示引用名称，保留名称本身的 Markdown 标点。 */
export function mindPreviewText(markdown: string): string {
  const markup = new RegExp(MIND_REF_RE.source + '|^\\s{0,3}(?:#{1,6}\\s+|>\\s?|-\\s\\[[ xX]\\]\\s*|[-*]\\s+|\\d+\\.\\s+)|[*`~]', 'gmu')
  return markdown.replace(markup, (match, type?: string, id?: string, label?: string) => {
    if (!type) return ''
    return isMindReferenceToken(type, id ?? '') ? (label ?? '') : match
  })
    .replace(/\s+/g, ' ')
    .trim()
}
