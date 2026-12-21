// 单进程合成队列，模拟查空 10ms 后写入。只计量写入至下一次领取。
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { Pool } from 'pg'
// 先构建 @gugu/web-host，再用 Node 直接运行脚本，测量生产入站实现。
import { createPostgresImInbox } from '../dist/modules/im/gateway/inbound/postgres-queue.js'
import { createImInboundEnvelope } from '../dist/modules/im/gateway/inbound/envelope.js'

const secret = randomUUID()
const binding = { ownerId: randomUUID(), botId: '71', platform: 'qq' as const }
const envelope = createImInboundEnvelope(secret)
const sealed = envelope.sealAdmitted(binding, {
  platform: 'qq', owner_user_id: binding.ownerId, bot_id: binding.botId, channel_id: binding.botId,
  chat_type: 'c2c', platform_user_id: 'synthetic-owner', message_id: 'synthetic-101',
  platform_message_id: 'synthetic-101', text: '合成消息', attachments: [],
})
const samples: number[] = []
for (let i = 0; i < 5; i++) {
  let queued = false
  const pool = { async query(_sql: string, args: unknown[]) {
    if (args.length > 1) queued = true
    return { rows: queued ? [{ id: '1-1', bound: true, payload: sealed }] : [] }
  } } as unknown as Pool
  const inbox = createPostgresImInbox(pool, secret)
  const { queue } = inbox.consume(new AbortController().signal)
  const wait = queue.consume(1, 1000)
  await delay(10)
  const start = performance.now()
  await inbox.enqueue(binding, sealed)
  const rows = await wait
  if (!rows.length && !(await queue.consume(1, 1000)).length) throw new Error('未收到合成消息')
  samples.push(performance.now() - start)
}
console.log({ wakeMedianMs: samples.sort((a,b) => a-b)[2] })
