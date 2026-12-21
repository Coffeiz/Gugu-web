import { chatReasoningOptions } from '@gugu/core/providers'
import { preferredPreset } from './preference.js'
import type { Pool } from 'pg'
import { z } from 'zod'
import { readConfigOverride } from '../../adapters/config/config-override-file.js'
import { resolvePlatformModelSettings } from '../agent/llm/platform.js'
import { resolveImVoiceSettings } from '../im/gateway/media/config.js'
import { readImagePresets } from '../agent/tools/image-presets.js'
import { supportsConfiguredVoiceModel } from '@gugu/core/agent/config/voice-availability'
import { withPostgresTransaction } from '../../adapters/database/postgres-transaction.js'

export const capability = z.enum(['llm','speech_to_text','image_generation'])
type Capability = z.infer<typeof capability>
export const presetRef = z.string().regex(/^preset:[A-Za-z0-9_-]{1,128}$/)
export const modelChoice = z.union([presetRef, z.number().int().positive().max(2147483647)]).nullable()
export const modelIdPattern = /^(platform|preset:[A-Za-z0-9_-]{1,128}|[1-9][0-9]{0,15})$/
export function modelChoiceOf(id?: string | null) {
  return id == null ? undefined : id === 'platform' ? null : id.startsWith('preset:') ? presetRef.parse(id) : Number(id)
}

// 后台唤醒和跨会话投递同样尊重目标会话的独立选择。
export async function sessionModelChoice(pool: Pick<Pool, 'query'>, identity: { ownerId: string; sessionId: string }) {
  const result = await pool.query<{ model_id: string | null }>(
    'SELECT model_id FROM agent_sessions WHERE user_id=$1 AND id=$2', [identity.ownerId, identity.sessionId])
  return modelChoiceOf(result.rows[0]?.model_id)
}

export function createModelCatalog(pool: Pool, path: string, env: NodeJS.ProcessEnv) {
  function read(kind: Capability) {
    const doc = readConfigOverride(path)
    if (kind === 'llm') {
      const presets = resolvePlatformModelSettings(doc,env).ai_presets
      return { defaultId: presets.initialRef, items: (presets.items ?? []).map(item => ({
        id: 'preset:' + item.id, provider: item.provider ?? '', model: item.model, ...chatReasoningOptions(item),
      })) }
    }
    const voice = kind === 'speech_to_text' ? resolveImVoiceSettings(doc,env) : null
    const images = voice ? null : readImagePresets(doc)
    const active = voice?.defaultId ?? images?.active_id
    const items = voice ? voice.items.filter(item => supportsConfiguredVoiceModel(item) && (item.api_key.trim() || item.provider === 'local')) : images?.items ?? []
    return { defaultId: active ? 'preset:' + active : null, items: items.filter(item => presetRef.safeParse('preset:' + item.id).success)
      .map(item => ({ id: 'preset:' + item.id, provider: item.provider, model: item.model })) }
  }
  const entries = (kind: Capability) => read(kind).items
  return {
    entries,
    async list(owner: string, kind: Capability) {
      const {items, defaultId: initial} = read(kind)
      const preferred = await preferredPreset(pool,owner,kind)
      const defaultId = items.find(item => item.id === (preferred ? 'preset:' + preferred : initial))?.id ?? null
      return { items, defaultId }
    },
    async select(owner: string, kind: Capability, id: string) {
      if (!entries(kind).some(item => item.id === id)) return false
      await withPostgresTransaction(pool, async client => {
        await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[owner])
        await client.query('DELETE FROM user_provider_bindings WHERE user_id=$1 AND capability=$2',[owner,kind])
        await client.query('UPDATE user_provider_credentials SET enabled=false WHERE user_id=$1 AND capability=$2 AND enabled',[owner,kind])
        await client.query(`INSERT INTO user_model_presets(user_id,capability,preset_id) VALUES ($1,$2,$3)
          ON CONFLICT(user_id,capability) DO UPDATE SET preset_id=excluded.preset_id`,[owner,kind,id.slice(7)])
      })
      return true
    },
  }
}
