import type { PoolClient } from 'pg'
import { createBackgroundCheckpointCodec, type EncodedCheckpointContext } from '@gugu/core/agent/run/checkpoint-worker'
import type { RunCheckpoint, RunIdentity } from '@gugu/core/agent'

export interface StoredCheckpoint {
  version: string | number
  nonce: Buffer
  payload: Buffer
  context_version: string | number | null
  context_nonce: Buffer | null
  context_payload: Buffer | null
}

export const checkpointColumns = `c.version,c.nonce,c.payload,
  x.version AS context_version,x.nonce AS context_nonce,x.payload AS context_payload`
export const checkpointReadSql = `SELECT ${checkpointColumns} FROM agent_run_checkpoints c
  LEFT JOIN agent_run_checkpoint_context x USING(user_id,session_id,run_id)
  WHERE c.user_id=$1 AND c.session_id=$2 AND c.run_id=$3`

export function createPostgresCheckpointCodec(secret: string) {
  const worker = createBackgroundCheckpointCodec(secret)
  return {
    async encode<C>(checkpoint: RunCheckpoint<C>, reusedVersion?: number) {
      if (checkpoint.context === null)
        return { ...await worker.encrypt(checkpoint), context: undefined, contextVersion: undefined }
      const contextVersion = reusedVersion ?? checkpoint.version
      const header = { ...checkpoint, context: null, checkpointContextVersion: contextVersion }
      const [head, context] = await Promise.all([
        worker.encrypt(header, true),
        reusedVersion === undefined ? worker.encryptContext(checkpoint.identity, contextVersion, checkpoint.context) : undefined,
      ])
      return { ...head, context, contextVersion }
    },
    decode<C>(identity: RunIdentity, row: StoredCheckpoint) {
      const context = row.context_version == null || !row.context_nonce || !row.context_payload ? undefined
        : { version: Number(row.context_version), nonce: row.context_nonce, payload: row.context_payload }
      return worker.decrypt<C>(identity, Number(row.version), row.nonce, row.payload, context, context !== undefined)
    },
  }
}

export async function writeCheckpointContext(client: PoolClient, scope: unknown[], context: EncodedCheckpointContext) {
  await client.query(`INSERT INTO agent_run_checkpoint_context(user_id,session_id,run_id,version,nonce,payload)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,session_id,run_id)
    DO UPDATE SET version=excluded.version,nonce=excluded.nonce,payload=excluded.payload`,
  [...scope, context.version, Buffer.from(context.nonce), Buffer.from(context.payload)])
}
