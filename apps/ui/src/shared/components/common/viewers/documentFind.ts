export interface DocumentMatch { from: number; to: number }

export function findDocumentMatches(text: string, query: string): DocumentMatch[] {
  if (!query) return []
  const literal = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return Array.from(text.matchAll(new RegExp(literal, 'giu')), match => ({
    from: match.index, to: match.index + match[0].length,
  }))
}

export function renderedDocumentText(root: HTMLElement | DocumentFragment) {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const nodes: Array<{ node: Text; start: number; end: number }> = []
  const chunks: string[] = []
  let offset = 0
  let previousBlock: Element | null | undefined
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data || node.parentElement?.closest('[aria-hidden="true"], [hidden], script, style, svg, .md-code-header')) continue
    const block = node.parentElement?.closest('p, li, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6')
    if (nodes.length && previousBlock !== block) { chunks.push('\n'); offset++ }
    previousBlock = block
    chunks.push(node.data)
    nodes.push({ node, start: offset, end: offset + node.length })
    offset += node.length
  }
  return { text: chunks.join(''), nodes }
}

export function findRenderedDocumentMatches(root: HTMLElement, query: string): Range[] {
  if (!query) return []
  const { text, nodes } = renderedDocumentText(root)
  let index = 0
  return findDocumentMatches(text, query).flatMap(({ from, to }) => {
    while (nodes[index] && nodes[index]!.end <= from) index++
    const first = nodes[index]
    if (!first || first.start > from) return []
    while (nodes[index] && nodes[index]!.end < to) index++
    const last = nodes[index]
    if (!last || last.start >= to) return []
    const range = root.ownerDocument.createRange()
    range.setStart(first.node, from - first.start)
    range.setEnd(last.node, to - last.start)
    return [range]
  })
}
