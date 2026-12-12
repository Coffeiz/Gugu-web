import { sql, type Kysely } from 'kysely'
import { dataContext } from '../../contracts/index.js'
import { databaseTime } from '../../data/codec.js'
import type { Database } from '../../data/schema.js'
import type { RunIdentity } from '../models.js'
import { assertRunIdentity } from '../run/codec.js'

export const backgroundWaitAnchorKind = 'subagent_background_wake'

/** 宿主已锁定拥有者的会话并确认空闲后，登记只有内部运行使用的消息坐标。 */
export async function writeBackgroundWakeAnchor(tx: Kysely<Database>, identity: RunIdentity,
  sequence: number, now: string, backend: 'sqlite' | 'postgres') {
  assertRunIdentity(identity)
  if (!Number.isSafeInteger(sequence) || sequence < 1) throw new RangeError('内部唤醒序号无效')
  const owner = dataContext(identity.ownerId).ownerId
  const ownerKey = backend === 'sqlite' ? owner.replaceAll('-', '') : owner
  const metadata = JSON.stringify({ kind: backgroundWaitAnchorKind })
  const contentJson = backend === 'postgres' ? sql`${metadata}::jsonb` : sql`${metadata}`
  const timestamp = databaseTime(now, backend)
  const createdAt = backend === 'postgres' ? sql`${timestamp}::timestamp` : sql`${timestamp}`
  const { rows: [row] } = await sql<{ id: number | string }>`
    INSERT INTO conversation_messages (session_id,conversation_seq,role,content,content_json,created_at,run_id)
    SELECT id,${sequence},'system','',${contentJson},${createdAt},${identity.runId}
    FROM conversation_sessions WHERE id=${identity.sessionId} AND user_id=${ownerKey}
      AND active_run_id IS NULL AND execution_state='idle' AND last_message_seq < ${sequence}
    RETURNING id
  `.execute(tx)
  return row ? Number(row.id) : null
}
