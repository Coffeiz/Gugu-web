export const ARK_IMAGE_ORIGIN = 'https://ark.cn-beijing.volces.com'
export function arkImageOrigin(value: string | undefined) {
  return /^https:\/\/ark\.cn-beijing\.volces\.com(?:\/api\/v3)?\/?$/u.test(value?.trim() ?? '') ? ARK_IMAGE_ORIGIN : null
}

export const SEEDREAM_IMAGE_MODELS = [
  { id: 'doubao-seedream-5-5-261028', name: 'Doubao-Seedream-5.5', family: '5.5' },
  { id: 'doubao-seedream-5-0-pro-260628', name: 'Doubao-Seedream-5.0-pro', family: '5.0' },
  { id: 'doubao-seedream-5-0-flash-260915', name: 'Doubao-Seedream-5.0-flash', family: '5.0' },
  { id: 'doubao-seedream-4-0-260415', name: 'Doubao-Seedream-4.0', family: '4.0' },
] as const
export const SEEDREAM_IMAGE_MODEL = SEEDREAM_IMAGE_MODELS[0].id

const retired = new Map([
  ['doubao-seedream-5-0-lite-260128', 'Doubao-Seedream-5.0-lite'],
  ['doubao-seedream-5-0-260128', 'Doubao-Seedream-5.0-lite'],
  ['doubao-seedream-4-5-251128', 'Doubao-Seedream-4.5'],
  ['doubao-seedream-4-0-250828', 'Doubao-Seedream-4.0'],
])

export function isSeedreamEndpoint(id: string) {
  return /^ep-[a-z0-9][a-z0-9-]{0,74}$/u.test(id)
}

export function seedreamModel(id: string) {
  if (id === 'doubao-seedream-4-0-20260415') return SEEDREAM_IMAGE_MODELS[3]
  return SEEDREAM_IMAGE_MODELS.find(model => model.id === id)
}

export function seedreamModelLabel(id: string) {
  return seedreamModel(id)?.name ?? retired.get(id) ?? id
}

export function isRetiredSeedreamModel(id: string) {
  return retired.has(id)
}
