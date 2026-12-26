import type { JsonObject } from '../contracts.js'

export const opencodeSearchSchema: JsonObject = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      minLength: 1,
      maxLength: 512,
      pattern: '\\S',
      description: '联网搜索查询词。',
    },
  },
  required: ['query'],
  additionalProperties: false,
}
