import digits from '@unicode/unicode-16.0.0/General_Category/Decimal_Number/code-points.mjs'
import { characterClass, escapePoint, emit } from '../../../scripts/unicode.ts'

// Unicode 16 DerivedNumericType.txt 中 Numeric_Type=Digit 的非十进制字符。
const extra = [
  [0xb2, 0xb3],
  [0xb9],
  [0x1369, 0x1371],
  [0x19da],
  [0x2070],
  [0x2074, 0x2079],
  [0x2080, 0x2089],
  [0x2460, 0x2468],
  [0x2474, 0x247c],
  [0x2488, 0x2490],
  [0x24ea],
  [0x24f5, 0x24fd],
  [0x24ff],
  [0x2776, 0x277e],
  [0x2780, 0x2788],
  [0x278a, 0x2792],
  [0x10a40, 0x10a43],
  [0x10e60, 0x10e68],
  [0x11052, 0x1105a],
  [0x1f100, 0x1f10a],
].flatMap(([a, b = a]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))
const starts = digits.filter((_, i) => i % 10 === 0)
if (
  digits.length !== 760 ||
  extra.length !== 128 ||
  digits.some((v, i) => v !== starts[Math.floor(i / 10)] + (i % 10))
)
  throw new Error('Unicode 16 数字集合与基准不一致')
const pattern = '[' + starts.map((v) => escapePoint(v) + '-' + escapePoint(v + 9)).join('') + ']'
const lines: string[] = []
for (let i = 0; i < starts.length; i += 8)
  lines.push(
    '  ' +
      starts
        .slice(i, i + 8)
        .map((v) => '0x' + v.toString(16))
        .join(', ') +
      ',',
  )
emit(
  new URL('../src/shared/unicode-decimal.ts', import.meta.url),
  `// 由 scripts/generate-tool-unicode.ts 生成；不要手工修改数字表。
// 来源：CPython 3.14 unicodedata.decimal，Unicode 16.0.0；760个数字/76个连续组。
// 不使用Node/ICU的Unicode属性；十进制转换仅处理Nd，isdigit保留Python的独立判定语义。
const decimalStarts: readonly number[] = Object.freeze([
${lines.join('\n')}
])

/** Unicode16 Nd精确字符类；组合RegExp时须使用u标志。 */
export const decimalDigitPattern = ${JSON.stringify(pattern)}

// Python isdigit额外接受的128个非十进制字符；不将它们转换成十进制ID。
const extraDigit = new RegExp(${JSON.stringify('^' + characterClass(extra) + '$')}, 'u')

function decimalValue(codepoint: number): number {
  let left = 0, right = decimalStarts.length - 1
  while (left <= right) {
    const middle = (left + right) >>> 1, start = decimalStarts[middle]!
    if (codepoint < start) right = middle - 1
    else if (codepoint > start + 9) left = middle + 1
    else return codepoint - start
  }
  return -1
}

/** 严格判定非空整段十进制数字；不接受符号、空白或更高Unicode版本新增数字。 */
export function isDecimalDigits(token: string): boolean {
  if (!token) return false
  for (const character of token) if (decimalValue(character.codePointAt(0)!) < 0) return false
  return true
}

/** 对齐Python str.isdigit的非空整段判定；不代表后续int转换一定成功。 */
export function isDigitString(token: string): boolean {
  if (!token) return false
  for (const character of token)
    if (decimalValue(character.codePointAt(0)!) < 0 && !extraDigit.test(character)) return false
  return true
}

/** 固定Unicode16逐码点转值；未映射字符原样保留，调用方仍须验证整段输入。 */
export function asciiDecimalDigits(token: string): string {
  return Array.from(token, character => {
    const value = decimalValue(character.codePointAt(0)!)
    return value < 0 ? character : String(value)
  }).join('')
}
`,
)
