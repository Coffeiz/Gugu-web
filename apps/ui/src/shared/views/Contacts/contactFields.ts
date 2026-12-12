import type { ClientFields } from '@gugu/core'

export function normalizeContactFields(fields: ClientFields): ClientFields {
  return {
    name: fields.name.trim(),
    email: fields.email?.trim() || null,
    phone: fields.phone?.trim() || null,
    address: fields.address?.trim() || null,
    notes: fields.notes ?? '',
  }
}
