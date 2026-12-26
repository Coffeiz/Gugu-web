export { strip } from '@gugu/model-gateway/strip'
import { CoreError } from '../contracts/error.js'

export function invalid(message: string): never {
  throw new CoreError('invalid_request', message)
}
export function object(value: unknown): asserts value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) invalid('必须提供对象')
}
export function onlyFields(value: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid('包含不支持的字段')
}
export function safeInteger(value: unknown, minimum = 1): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    invalid('整数参数无效')
  return value
}
export function length(value: string): number {
  return Array.from(value).length
}
// 兼容旧 stages_json 的 JSON 分隔符；不替换字符串内部字符。
export function stringifySpacedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stringifySpacedJson).join(', ')}]`
  if (value !== null && typeof value === 'object')
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${stringifySpacedJson(item)}`)
      .join(', ')}}`
  const result = JSON.stringify(value)
  if (result === undefined) invalid('值不能序列化')
  return result
}
