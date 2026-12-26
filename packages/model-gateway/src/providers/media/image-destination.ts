import { MINIMAX_IMAGE_MODEL, minimaxImageOrigin } from '../minimax/image-generation.js'
import { arkImageOrigin, isSeedreamImageTarget } from '../volcengine/image-generation.js'

export type ImageGenerationDestination =
  | { provider: 'minimax'; api_format: 'minimax-image'; base_url: string; model: typeof MINIMAX_IMAGE_MODEL }
  | { provider: 'volcengine'; api_format: 'ark-image'; base_url: string; model: string }

export function imageGenerationDestination(input: { provider?: string; api_format?: string; base_url?: string; model?: string }): ImageGenerationDestination | null {
  if (input.provider === 'minimax' && input.api_format === 'minimax-image' && input.model === MINIMAX_IMAGE_MODEL) {
    const base_url = minimaxImageOrigin(input.base_url)
    if (base_url) return { provider: input.provider, api_format: input.api_format, base_url, model: input.model }
  }
  if (input.provider === 'volcengine' && input.api_format === 'ark-image' && input.model && isSeedreamImageTarget(input.model)) {
    const base_url = arkImageOrigin(input.base_url)
    if (base_url) return { provider: input.provider, api_format: input.api_format, base_url, model: input.model }
  }
  return null
}
