import { expect, it } from 'vitest'
import { sql, type Kysely } from 'kysely'
import { createSqlAgentPendingQueue, QueueConflict, QueueSessionNotFound } from '../../src/agent/sessions/pending-queue.js'

export function agentQueueContract(name: string, open: () => Promise<{ db: Kysely<any>; owner: string; other: string; close(): Promise<void> }>, dialect: 'postgres' | 'sqlite') {
  it(name, async () => {
    const { db, owner, other, close } = await open()
    try {
      let now = 100, serial = 0
      const queue = createSqlAgentPendingQueue(db, dialect, { isSessionActive: async () => false, nowSeconds: () => now, createToken: () => `token-${++serial}` })
      expect(() => queue.replaceDraft(owner, 'import-invalid', [{ key: Number.MAX_SAFE_INTEGER + 1, text: '无效' }])).toThrow('队列项目无效')
      expect(() => queue.replaceDraft(owner, 'import-invalid', [{ key: 1, text: '无效', _claim_token: '伪造' }])).toThrow('队列项目无效')
      await queue.replaceDraft(owner, 'import-extra', [{ key: 2, text: '附件', attachments: [{ name: '合成', ignored: '不得保存' }] }])
      expect((await queue.readQueue(owner, 'import-extra'))?.items).toEqual([{ key: 2, text: '附件', attachments: [{ name: '合成' }], references: [], queue_id: 'import-extra', session_id: null, claimed: false }])
      await queue.replaceDraft(owner, 'import-extra', [])
      await queue.replaceDraft(owner, 'import-skill', [{ key: 3, text: '使用技能', references: [{ type: 'skill', id: 'skill-demo', label: '示例' }] }])
      expect((await queue.readQueue(owner, 'import-skill'))?.items[0]?.references).toEqual([{ type: 'skill', id: 'skill-demo', label: '示例' }])
      expect(() => queue.replaceDraft(owner, 'import-invalid', [{ key: 4, text: '无效', references: [{ type: 'skill', id: '../escape', label: '示例' }] }])).toThrow('队列项目无效')
      await queue.replaceDraft(owner, 'import-skill', [])

      await queue.replaceDraft(owner, 'import-1', [{ key: 8, text: '草稿' }, { key: 9, text: '下一条' }])
      await queue.patch(owner, 'import-1', null, [], [], { kind: 'move', key: 9, target: 8, expectedOrder: [8, 9] })
      await queue.patch(owner, 'import-1', null, [], [], { kind: 'edit', key: 9, expectedText: '下一条', text: '调整后' })
      expect((await queue.readQueue(owner, 'import-1'))!.items.map(item => item.text)).toEqual(['调整后', '草稿'])
      await expect(queue.patch(other, 'import-1', null, [], [], { kind: 'edit', key: 9, expectedText: '调整后', text: '越权' })).rejects.toBeInstanceOf(QueueConflict)
      const storageOwner = dialect === 'sqlite' ? owner.replaceAll('-', '') : owner
      const payload = JSON.stringify([{ key: 8, text: '草稿', _claim_token: 'draft-secret', _claim_until: 200 }])
      const json = dialect === 'postgres' ? sql`${payload}::jsonb` : sql`${payload}`
      await sql`UPDATE conversation_pending_queues SET items=${json} WHERE user_id=${storageOwner} AND queue_id='import-1'`.execute(db)
      const drafts = await queue.readImportedDrafts(owner)
      expect(drafts[0]?.items[0]?.claimed).toBe(true)
      expect(JSON.stringify(drafts)).not.toContain('draft-secret')
      expect(JSON.stringify(drafts)).not.toContain('_claim_until')
      expect((await queue.readImportedDrafts(other))).toEqual([])
      await queue.patch(owner, 'session-1', 1, [{ key: 1, text: '问题' }], [])
      await expect(queue.patch(other, 'session-1', 1, [], [])).rejects.toBeInstanceOf(QueueSessionNotFound)
      expect(() => queue.replaceDraft(owner, 'session-1', [])).toThrow(QueueConflict)
      const claims = await Promise.all([queue.claim(owner, 1, 'session-1', 1), queue.claim(owner, 1, 'session-1', 1)])
      expect(claims.filter(item => item.claimToken)).toHaveLength(1)
      const first = claims.find(item => item.claimToken)!.claimToken!
      await queue.patch(owner, 'session-1', 1, [{ key: 1, text: '更新' }], [])
      const visible = await queue.readQueue(owner, 'session-1')
      expect(visible?.items[0]).toMatchObject({ claimed: true, text: '问题' })
      expect(JSON.stringify(visible)).not.toContain(first)
      expect(JSON.stringify(visible)).not.toContain('_claim_until')
      now += 61
      expect((await queue.readQueue(owner, 'session-1'))?.items[0]?.claimed).toBe(false)
      const next = await queue.claim(owner, 1, 'session-1', 1)
      expect(await queue.release(owner, 1, 'session-1', 1, first)).toBe(false)
      expect(await queue.release(owner, 1, 'session-1', 1, next.claimToken!)).toBe(true)
      const edit = (key: number, expectedText: string, text: string) =>
        queue.patch(owner, 'session-1', 1, [], [], { kind: 'edit', key, expectedText, text })
      const move = (key: number, target: number, expectedOrder: number[]) =>
        queue.patch(owner, 'session-1', 1, [], [], { kind: 'move', key, target, expectedOrder })
      await queue.patch(owner, 'session-1', 1, [
        { key: 2, text: '原文', attachments: [{ name: '合成图片' }], references: [{ type: 'skill', id: 'skill-demo', label: '示例' }] },
        { key: 3, text: '第三条' },
      ], [])
      const changes = await Promise.allSettled([move(2, 1, [1, 2, 3]), move(3, 1, [1, 2, 3])])
      expect(changes.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      const order = (await queue.readQueue(owner, 'session-1'))!.items.map(item => item.key as number)
      expect(await queue.claim(owner, 1, 'session-1', 1)).toMatchObject({ claimToken: null, reason: 'queue_changed' })
      const edits = await Promise.allSettled([edit(2, '原文', '版本甲'), edit(2, '原文', '版本乙')])
      expect(edits.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      const edited = (await queue.readQueue(owner, 'session-1'))!.items.find(item => item.key === 2)!
      expect(edited).toMatchObject({ attachments: [{ name: '合成图片' }], references: [{ type: 'skill', id: 'skill-demo' }] })
      const head = order[0]!
      const [claim, reorder] = await Promise.allSettled([queue.claim(owner, 1, 'session-1', head), move(head, 1, order)])
      if (claim.status === 'fulfilled' && claim.value.claimToken) {
        expect(reorder).toMatchObject({ status: 'rejected', reason: expect.any(QueueConflict) })
        await expect(edit(head, String(claim.value.text), '禁止覆盖')).rejects.toBeInstanceOf(QueueConflict)
        if (head === 2) expect(claim.value.text).toBe(edited.text)
        await queue.release(owner, 1, 'session-1', head, claim.value.claimToken)
      } else {
        expect(claim).toMatchObject({ status: 'fulfilled', value: { reason: 'queue_changed' } })
        expect(reorder.status).toBe('fulfilled')
      }
      const reserved = (await queue.readQueue(owner, 'session-1'))!.items
      const beforeSteer = reserved.map(item => item.key as number)
      const takeDraft = () => queue.patch(owner, 'import-1', null, [], [],
        { kind: 'take', key: 8, expectedText: '草稿' })
      await expect(takeDraft()).rejects.toBeInstanceOf(QueueConflict)
      now = 201
      // 租约到期后，两次并发取回只允许一次成功。
      const draftTake = await Promise.allSettled([takeDraft(), takeDraft()])
      expect(draftTake.filter(result => result.status === 'fulfilled')).toHaveLength(1)
      expect(await queue.readQueue(owner, 'import-1')).toBeNull()
      const steeringPayload = JSON.stringify(reserved.map(({ claimed, session_id, queue_id, ...item }, index) =>
        index === 1 ? { ...item, _steer_run_id: 'synthetic-run' } : item))
      const steeringJson = dialect === 'postgres' ? sql`${steeringPayload}::jsonb` : sql`${steeringPayload}`
      await sql`UPDATE conversation_pending_queues SET items=${steeringJson} WHERE user_id=${storageOwner} AND queue_id='session-1'`.execute(db)
      expect((await queue.readQueue(owner, 'session-1'))!.items[1]).toMatchObject({ steering: true })
      await expect(edit(beforeSteer[1]!, String(reserved[1]!.text), '禁止覆盖引导')).rejects.toBeInstanceOf(QueueConflict)
      await expect(move(beforeSteer[0]!, beforeSteer[2]!, beforeSteer)).rejects.toBeInstanceOf(QueueConflict)
      expect(await queue.readQueue(other, 'session-1')).toBeNull()
    } finally { await close() }
  })
}
