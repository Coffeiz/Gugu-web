// 保留换行符供范围读取和编辑使用。文末单个换行不产生额外的空行。
export function physicalLines(text: string): string[] {
  return text.match(/[^\n\r\v\f\x1c-\x1e\x85\u2028\u2029]*(?:\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]|$)/gu)?.filter(Boolean) ?? []
}

export function lineEnding(line: string): string {
  return line.match(/(?:\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029])$/u)?.[0] ?? ''
}

export function lineText(line: string): string {
  return line.slice(0, line.length - lineEnding(line).length)
}

export function numberedContent(lines: readonly string[], start = 1): string {
  return lines.map((line, index) => `L${start + index}:${lineText(line)}`).join('\n')
}
