import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * 桌面端的服务器地址配置。
 *
 * 官方服务器在构建时固定进产物，用户仍可在登录页填写自定义地址连接自部署的 Web Host。
 * 开发和构建各用一组：development 指向本机 Web Host，official 指向线上服务。
 * 环境变量优先于配置文件，便于 CI 覆盖成预发地址。
 */
export interface OriginGroup {
  /** 业务 API 根地址：登录、积分、同步、通知等全部走这里。 */
  cloud: string
  /** 更新检查根地址。 */
  release: string
}

export type OriginMode = 'official' | 'development'

const configPath = resolve(dirname(fileURLToPath(import.meta.url)), '../config/origins.json')

function readConfig(): Record<OriginMode, OriginGroup> {
  const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as Record<OriginMode, OriginGroup>
  for (const mode of ['official', 'development'] as const) {
    const group = parsed[mode]
    if (!group?.cloud || !group?.release) throw new Error(`origins.json 缺少 ${mode} 配置`)
  }
  return parsed
}

/** 解析最终地址：环境变量优先，其次配置文件对应分组。 */
export function resolveOrigins(mode: OriginMode, env: NodeJS.ProcessEnv = process.env): OriginGroup {
  const config = readConfig()
  const fallback = config[mode]
  return {
    cloud: env.GUGU_CLOUD_ORIGIN?.trim() || fallback.cloud,
    release: env.GUGU_RELEASE_API_ORIGIN?.trim() || fallback.release,
  }
}
