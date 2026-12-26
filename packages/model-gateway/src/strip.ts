// 对齐 Python str.strip 的空白集合，包括四个分隔控制符，保留 BOM。
const stripWhitespace = /^[\u0009-\u000d\u001c-\u0020\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]$/u
export function strip(value: string): string {
  let start = 0, end = value.length
  // 单字符判定、双端扫描，避免长内部空白在尾部匹配失败时重复回溯。
  while (start < end && stripWhitespace.test(value[start]!)) start++
  while (end > start && stripWhitespace.test(value[end - 1]!)) end--
  return value.slice(start, end)
}
