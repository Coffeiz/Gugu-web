import { z } from 'zod'
export const capability = z.enum(['llm','speech_to_text','image_generation'])
export type Capability = z.infer<typeof capability>
export const presetRef = z.string().regex(/^preset:[A-Za-z0-9_-]{1,128}$/)
export const modelChoice = z.union([presetRef, z.number().int().positive().max(2147483647)]).nullable()
export const modelIdPattern = /^(platform|preset:[A-Za-z0-9_-]{1,128}|[1-9][0-9]{0,15})$/
export function modelChoiceOf(id?: string | null) {
  return id == null ? undefined : id === 'platform' ? null : id.startsWith('preset:') ? presetRef.parse(id) : modelChoice.parse(z.string().regex(/^[1-9][0-9]*$/).transform(Number).parse(id))
}

/** 新运行读取当前模型。恢复运行时使用已经绑定的模型，null 表示宿主提供的模型。 */
export async function resolveModelSelection<Id extends string | number>(
  bound: Id | null | undefined,
  readCurrent: () => Id | null | Promise<Id | null>,
): Promise<Id | null> {
  return bound === undefined ? readCurrent() : bound
}
