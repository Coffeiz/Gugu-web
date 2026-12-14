import { readFileSync, writeFileSync } from 'node:fs'

export const escapePoint = (code: number) => '\\u{' + code.toString(16) + '}'
export function characterClass(points: number[]) {
  let result = '['
  for (let i = 0; i < points.length; i++) {
    const start = points[i]
    while (points[i + 1] === points[i] + 1) i++
    result += escapePoint(start)
    if (points[i] !== start) result += '-' + escapePoint(points[i])
  }
  return result + ']'
}
export function emit(target: URL, source: string) {
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== source) throw new Error('Unicode 16 生成结果与仓库不一致')
  } else writeFileSync(target, source)
}
