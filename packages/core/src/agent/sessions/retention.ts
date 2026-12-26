import { sql, type Kysely, type Transaction } from 'kysely'
import { dataContext } from '../../contracts/index.js'
import { integer, uuid } from '../../data/codec.js'

const retain = 2000
const batchSize = 500
const pendingRunPrefix = 'im-pending:'

/** 宿主在删除事务中登记回收任务，返回需要在提交后执行的操作。 */
export interface SessionAttachmentCleanup<DB> {
  stage(tx: Transaction<DB>, owner: string, storageKeys: readonly string[]): Promise<() => Promise<void>>
  sweep(shouldStop: () => boolean): Promise<void>
}

/** 分批裁剪摘要覆盖范围内的历史，每批提交后才尝试回收不再被引用的附件。 */
export function createSqlSessionHistoryTrimmer<DB>(db: Kysely<DB>, backend: 'postgres' | 'sqlite',
  cleanup?: SessionAttachmentCleanup<DB>,
  ordinaryOnly = false) {
  return async (rawOwnerId: string, sessionId: number): Promise<void> => {
    const owner = dataContext(rawOwnerId).ownerId
    const storedOwner = backend === 'sqlite' ? owner.replaceAll('-', '') : owner
    if (!Number.isSafeInteger(sessionId) || sessionId < 1) throw new TypeError('会话 ID 无效')
    let started = false
    for (;;) {
      const afterCommit = await db.transaction().execute(async tx => {
        // 与 Run 获取会话执行状态及消息写入使用同一行锁。运行中的会话留给下次清理。
        const session = (await sql<{ baseline_message_seq: number | string }>`
          SELECT baseline_message_seq FROM agent_sessions
          WHERE id=${sessionId} AND user_id=${storedOwner} AND execution_state='idle' AND active_run_id IS NULL
          ${ordinaryOnly ? sql`AND (source='web' OR source IS NULL) AND pending_message_count=0 AND last_message_seq > ${retain}` : sql``}
          ${backend === 'postgres' ? sql`FOR UPDATE` : sql``}`.execute(tx)).rows[0]
        if (!session) return null
        if (!started && !(await sql`SELECT 1 FROM agent_messages WHERE session_id=${sessionId}
          ORDER BY message_seq LIMIT 1 OFFSET ${retain}`.execute(tx)).rows.length) return null

        const summary = (await sql<{ covers_until_seq: number | string | null }>`
          SELECT covers_until_seq FROM agent_messages WHERE session_id=${sessionId} AND role='summary'
          ORDER BY message_seq DESC LIMIT 1`.execute(tx)).rows[0]
        if (!summary) return null
        const baseline = integer(summary.covers_until_seq ?? 0) || integer(session.baseline_message_seq)
        if (baseline <= 0) return null

        const order = sql`COALESCE(history_anchor_seq,message_seq)`
        const { rows } = await sql<{ id: number }>`SELECT id FROM agent_messages
          WHERE session_id=${sessionId} AND ${order}<=${baseline} AND role<>'summary'
            AND (run_id IS NULL OR run_id NOT LIKE ${pendingRunPrefix + '%'})
            AND NOT EXISTS (SELECT 1 FROM agent_session_pins p
              WHERE p.session_id=${sessionId} AND p.message_id=agent_messages.id)
            ${backend === 'sqlite' || !cleanup ? sql`AND NOT EXISTS (SELECT 1 FROM chat_attachments a
              WHERE a.user_id=${storedOwner} AND a.message_id=agent_messages.id)` : sql``}
            AND id NOT IN (SELECT id FROM agent_messages WHERE session_id=${sessionId}
              ORDER BY ${order} DESC,message_seq DESC LIMIT ${retain})
          ORDER BY ${order},CASE WHEN history_anchor_seq IS NOT NULL THEN 0 ELSE 1 END,message_seq
          LIMIT ${batchSize}`.execute(tx)
        if (!rows.length) {
          await sql`DELETE FROM interaction_prompts
            WHERE session_id=${sessionId} AND user_id=${storedOwner} AND status IN ('resolved','expired','cancelled')
              AND created_at < (SELECT min(created_at) FROM agent_messages
                WHERE session_id=${sessionId} AND role<>'summary')`.execute(tx)
          return null
        }
        const ids = sql.join(rows.map(row => row.id))
        // 未装配回收端口时保留含附件的原消息，避免丢失最后一条存储引用。
        const removedAttachments = backend === 'postgres' && cleanup ? (await sql<{ storage_key: string }>`
          DELETE FROM chat_attachments WHERE user_id=${storedOwner} AND message_id IN (${ids})
          RETURNING storage_key`.execute(tx)).rows : []
        // 增量重建不会再扫描被删除的消息，同一事务清除旧索引及正文。
        await sql`DELETE FROM knowledge_index_entries WHERE owner_user_id=${storedOwner}
          AND source_type='conversation' AND source_id IN (${sql.join(rows.map(row => String(row.id)))})`.execute(tx)
        await sql`DELETE FROM agent_messages WHERE session_id=${sessionId} AND id IN (${ids})`.execute(tx)
        if (removedAttachments.length && cleanup) return cleanup.stage(tx, owner, removedAttachments.map(row => row.storage_key))
        return undefined
      })
      if (afterCommit === null) return
      started = true
      await afterCommit?.()
    }
  }
}

/** 普通会话结束时按需清理，定期按主键分页补扫，IM 与子 Agent 由各自的生命周期负责。 */
export function createSessionHistoryMaintenance<DB>(db: Kysely<DB>, backend: 'postgres' | 'sqlite',
  cleanup?: SessionAttachmentCleanup<DB>) {
  const trim = createSqlSessionHistoryTrimmer(db, backend, cleanup, true)
  async function sweep(shouldStop: () => boolean = () => false) {
    // 后续可能没有任何会话达到保留上限，仍须补扫先前的文件回收任务。
    if (!shouldStop()) await cleanup?.sweep(shouldStop)
    let cursor = 0
    while (!shouldStop()) {
      const page = await sql<{ id: number; user_id: string }>`SELECT id,user_id FROM agent_sessions
        WHERE id>${cursor} AND user_id IS NOT NULL AND (source='web' OR source IS NULL)
          AND last_message_seq>${retain} AND execution_state='idle' AND active_run_id IS NULL
        ORDER BY id LIMIT 32`.execute(db)
      if (!page.rows.length) return
      for (const session of page.rows) {
        if (shouldStop()) return
        cursor = integer(session.id)
        await trim(uuid(session.user_id), cursor)
      }
    }
  }
  // 只在运行提交后调用。资格始终在事务中复核，维护失败交给定期补扫。
  async function afterSettled(owner: string, session: string | number, diagnose?: () => void) {
    try { await trim(owner, Number(session)) }
    catch {
      try { diagnose?.() } catch { /* 诊断不可改变已提交的终态 */ }
    }
  }
  return { trim, sweep, afterSettled }
}
