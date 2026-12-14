import common from '@unicode/unicode-16.0.0/Case_Folding/C/code-points.mjs'
import full from '@unicode/unicode-16.0.0/Case_Folding/F/code-points.mjs'
import simple from '@unicode/unicode-16.0.0/Simple_Case_Mapping/Lowercase/code-points.mjs'
import special from '@unicode/unicode-16.0.0/Special_Casing/Lowercase/code-points.mjs'
import cased from '@unicode/unicode-16.0.0/Binary_Property/Cased/code-points.mjs'
import ignored from '@unicode/unicode-16.0.0/Binary_Property/Case_Ignorable/code-points.mjs'
import { characterClass, emit } from '../../../scripts/unicode.ts'

const folding: string[] = [],
  overrides: string[] = []
for (const code of [...new Set([...common.keys(), ...full.keys(), ...simple.keys(), ...special.keys()])].sort(
  (a, b) => a - b,
)) {
  const fold = String.fromCodePoint(...(full.get(code) ?? [common.get(code) ?? code]))
  const lower = String.fromCodePoint(...(special.get(code) ?? [simple.get(code) ?? code]))
  const row = (value: string) =>
    '  ' +
    code +
    ': ' +
    JSON.stringify(value).replace(/[^ -~]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) +
    ','
  if (fold !== String.fromCodePoint(code)) folding.push(row(fold))
  if (lower !== fold) overrides.push(row(lower))
}
emit(
  new URL('../src/unicode.ts', import.meta.url),
  `// 由 packages/search/scripts/generate-unicode.ts 生成；不要手工编辑映射。
// 来源：CPython 3.14 str.casefold/str.lower，Unicode 16.0.0。搜索索引与查询共用此表。
// 使用完整映射，不依赖 Node/ICU 的 Unicode 版本；不执行 NFKC 或土耳其语特例。
const folding: Readonly<Record<number, string>> = Object.freeze({
${folding.join('\n')}
})

/** Unicode16完整折叠；用于查询去重和片段选词，不改变原词或数据库匹配。 */
export function casefoldSearchText(value: string): string {
  return Array.from(value, character => folding[character.codePointAt(0)!] ?? character).join('')
}

const lowerOverrides: Readonly<Record<number, string>> = Object.freeze({
${overrides.join('\n')}
})

// 固定Unicode16类别；不依赖Node/ICU的属性版本。
const cased = /^${characterClass(cased)}$/u
const caseIgnorable = /^${characterClass(ignored)}$/u


/** Python Unicode16默认lower，含Final_Sigma上下文；不执行locale变体、casefold或NFKC。 */
export function lowerSearchText(value: string): string {
  const characters = Array.from(value), nextCased = new Uint8Array(characters.length)
  let following = false
  for (let index = characters.length - 1; index >= 0; index--) {
    const character = characters[index]!
    nextCased[index] = Number(following)
    if (!caseIgnorable.test(character)) following = cased.test(character)
  }
  let preceding = false
  const result: string[] = []
  for (let index = 0; index < characters.length; index++) {
    const character = characters[index]!, codepoint = character.codePointAt(0)!
    result.push(character === 'Σ' && preceding && nextCased[index] === 0
      ? 'ς' : lowerOverrides[codepoint] ?? folding[codepoint] ?? character)
    if (!caseIgnorable.test(character)) preceding = cased.test(character)
  }
  return result.join('')
}
`,
)
