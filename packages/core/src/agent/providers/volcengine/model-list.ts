import { z } from 'zod'
import { isRetiredSeedreamModel, seedreamModel } from './models.js'

const directory = z.object({ data: z.array(z.object({
  id: z.string().min(1).max(200), domain: z.string().nullish(),
})) })

/** 方舟目录返回账号可见的基础模型版本。无领域标记时只识别已知 Seedream ID。 */
export function arkImageModelIds(payload: unknown) {
  const { data } = directory.parse(payload)
  return [...new Set(data.filter(model => model.domain
    ? model.domain === 'ImageGeneration'
    : seedreamModel(model.id) || isRetiredSeedreamModel(model.id)).map(model => model.id))]
}
