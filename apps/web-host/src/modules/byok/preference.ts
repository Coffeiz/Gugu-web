import type { PoolClient } from 'pg'
export async function preferredPreset(client: Pick<PoolClient,'query'>, owner: string, kind: string) {
  const result = await client.query<{preset_id:string}>(
    'SELECT preset_id FROM user_model_presets WHERE user_id=$1 AND capability=$2', [owner,kind])
  return result.rows[0]?.preset_id
}
