import { z } from 'zod'

export const desktopByokModelPath = '/api/v1/byok/desktop-model'
export const desktopByokInferenceRoot = '/api/v1/byok/desktop-inference/v1'
export const desktopByokRefHeader = 'x-gugu-model-ref'
export const desktopByokRefPattern = /^byok_([0-9a-z]{1,11})_([a-f0-9]{40})$/
export const desktopPlatformRefPattern = /^host_([a-f0-9]{12})_([a-f0-9]{36})$/
export const desktopAccountModelRefPattern = /^(?:byok_[0-9a-z]{1,11}_[a-f0-9]{40}|host_[a-f0-9]{12}_[a-f0-9]{36})$/
export const desktopByokModelIdPattern = /^((?:byok_[0-9a-z]{1,11}_[a-f0-9]{40}|host_[a-f0-9]{12}_[a-f0-9]{36}))_([a-f0-9]{20})$/

export const desktopByokEndpoints = {
  openai: '/chat/completions',
  responses: '/responses',
  anthropic: '/messages',
  ollama: '/api/chat',
} as const

export const desktopByokModelSchema = z.object({
  ref: z.string().regex(desktopAccountModelRefPattern),
  model: z.string().min(1).max(256),
  provider: z.string().min(1).max(64),
  api_format: z.enum(['openai', 'responses', 'anthropic', 'ollama']),
  context_tokens: z.number().int().positive(),
  max_tokens: z.number().int().positive(),
  thinking: z.string().nullable().optional(),
  reasoning_effort: z.string().optional(),
  reasoning_persistence: z.string().optional(),
  image: z.boolean(),
  audio: z.boolean(),
  video: z.boolean(),
  image_detail: z.string().optional(),
}).strict()
