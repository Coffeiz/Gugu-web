import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { expect } from 'vitest'
import { createSessionHistoryMaintenance } from '../../../src/agent/sessions/retention.js'
import type { SqlDataRuntime } from '../../../src/data/runtime.js'

/** 两个后端使用同一组历史。越权、待处理消息和置顶记录都不能被清理。 */
export async function checkRetention({ db, backend }: SqlDataRuntime, owner: string) {
  const key = backend === 'sqlite' ? owner.replaceAll('-', '') : owner
  const time = '2026-01-01 00:00:00'
  await sql`INSERT INTO agent_sessions(id,user_id,title,title_locked,summary,source,context_epoch,
    last_message_seq,execution_state,pending_message_count,created_at,updated_at)
    VALUES (1,${key},'合成会话',false,'','web',1,2003,'idle',1,${time},${time})`.execute(db)
  await sql`INSERT INTO agent_messages(id,session_id,message_seq,role,content,created_at)
    WITH RECURSIVE series(seq) AS (SELECT 1 UNION ALL SELECT seq+1 FROM series WHERE seq<2003)
    SELECT seq,1,seq,'user','合成历史',${time} FROM series`.execute(db)
  await sql`UPDATE agent_messages SET role='summary',covers_until_seq=3 WHERE id=2003`.execute(db)
  await sql`INSERT INTO agent_session_pins(id,session_id,message_id,event_id,pinned_at)
    VALUES ('pin',1,1,'',${time})`.execute(db)
  const earliest = async () => (await sql<{ id: number }>`SELECT id FROM agent_messages WHERE id<=4 ORDER BY id`.execute(db)).rows.map(row => row.id)
  const history = createSessionHistoryMaintenance(db, backend)
  await history.afterSettled(owner, '1')
  await sql`UPDATE agent_sessions SET pending_message_count=0 WHERE id=1`.execute(db)
  for (const state of ['waiting', 'running', 'idle']) {
    const active = state === 'idle' ? 'pending-run' : null
    await sql`UPDATE agent_sessions SET execution_state=${state},active_run_id=${active} WHERE id=1`.execute(db)
    await history.afterSettled(owner, 1)
    await history.sweep()
    expect(await earliest()).toEqual([1, 2, 3, 4])
  }
  await sql`UPDATE agent_sessions SET active_run_id=NULL WHERE id=1`.execute(db)
  await history.afterSettled(randomUUID(), 1)
  expect(await earliest()).toEqual([1, 2, 3, 4])
  await history.afterSettled(owner, 1)
  expect(await earliest()).toEqual([1, 4])
  await sql`DELETE FROM agent_session_pins WHERE message_id=1`.execute(db)
  await history.sweep()
  await history.sweep()
  expect(await earliest()).toEqual([4])

  // 保留窗口按有效记录数计算，最大序号一直是 2003。
  await sql`DELETE FROM agent_messages WHERE id=4`.execute(db)
  await sql`UPDATE agent_messages SET covers_until_seq=6 WHERE id=2003`.execute(db)
  const count = async () => Number((await sql<{ total: string | number }>`SELECT count(*) AS total FROM agent_messages`.execute(db)).rows[0]!.total)
  await history.trim(owner, 1)
  expect(await count()).toBe(1999)
  for (const seq of [4, 3]) {
    await sql`INSERT INTO agent_messages(id,session_id,message_seq,role,content,created_at)
      VALUES (${seq},1,${seq},'user','合成历史',${time})`.execute(db)
    if (seq === 3) {
      await sql`UPDATE agent_sessions SET execution_state='running' WHERE id=1`.execute(db)
      await history.sweep()
      expect(await count()).toBe(2001)
      await sql`UPDATE agent_sessions SET execution_state='idle' WHERE id=1`.execute(db)
      await sql`UPDATE agent_messages SET role='user' WHERE id=2003`.execute(db)
      await history.trim(owner, 1)
      expect(await count()).toBe(2001)
      await sql`UPDATE agent_messages SET role='summary' WHERE id=2003`.execute(db)
    }
    await history.trim(owner, 1)
    expect(await count()).toBe(2000)
    expect(await earliest()).toEqual([4])
  }

  // 跨越 500 条的批次边界，核对完整窗口及最新序号。
  await sql`INSERT INTO agent_messages(id,session_id,message_seq,role,content,created_at)
    WITH RECURSIVE series(seq) AS (SELECT 2004 UNION ALL SELECT seq+1 FROM series WHERE seq<2510)
    SELECT seq,1,seq,'user','新增历史',${time} FROM series`.execute(db)
  await sql`UPDATE agent_sessions SET last_message_seq=2510 WHERE id=1`.execute(db)
  await sql`UPDATE agent_messages SET covers_until_seq=510 WHERE id=2003`.execute(db)
  await history.sweep()
  expect(await count()).toBe(2000)
  const range = await sql<{ first_id: number; last_id: number }>`SELECT min(id) AS first_id,max(id) AS last_id FROM agent_messages`.execute(db)
  expect(range.rows[0]).toMatchObject({ first_id: 511, last_id: 2510 })
}
