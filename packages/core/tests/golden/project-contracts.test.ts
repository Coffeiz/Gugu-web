import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  normalizeProjectStages,
  prepareProjectCreate,
  prepareClientFields,
  replaceProjectStages,
} from '../../src/index.js'

const cases = JSON.parse(
  readFileSync(new URL('../fixtures/core-contracts.json', import.meta.url), 'utf8'),
)

for (const [index, item] of cases.entries()) {
  it(`项目与联系人契约 #${index + 1} ${item.method}`, () => {
    function apply() {
      switch (item.method) {
        case 'normalize': return normalizeProjectStages(item.input)
        case 'create': return prepareProjectCreate(item.input)
        case 'client': return prepareClientFields(item.input, item.creating ?? true)
        case 'replace': return replaceProjectStages(item.old, item.current, item.input)
        default: throw new Error('未知的契约用例')
      }
    }
    if (item.expected.error) {
      expect(apply).toThrowError(expect.objectContaining({ name: 'CoreError', code: item.expected.error }))
    } else {
      expect(apply()).toEqual(item.expected.result)
    }
  })
}
