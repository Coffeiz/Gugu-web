import { z } from 'zod'

export const contactInputs = {
  contact_id: z.number().int().positive().safe().nullable().optional(),
  contact_query: z.string().trim().min(1).max(200).optional(),
}

export const contactProperties = {
  contact_id: { type: ['integer', 'null'], minimum: 1, description: '已有联系人 ID，传 null 解除关联' },
  contact_query: { type: 'string', minLength: 1, maxLength: 200, description: '已有联系人唯一全名，与 contact_id 二选一' },
}

export function validContactInput(value: Record<string, unknown>) {
  return value.client === undefined && (value.contact_id === undefined || value.contact_query === undefined)
}
