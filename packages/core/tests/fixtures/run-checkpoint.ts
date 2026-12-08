import type { RunIdentity } from '../../src/agent/models.js'
import { fixture } from '../agent/run/fixtures.js'

/** 使用真实 Runner 的初始状态，避免持久化夹具遗漏新增字段。 */
export async function initialCheckpoint(identity: RunIdentity) {
  const f = fixture()
  const run = f.harness.start(identity)
  await run.next()
  const checkpoint = f.records.get(f.idKey(identity))
  if (!checkpoint) throw new Error('Runner 未创建初始检查点')
  await run.return(checkpoint)
  return checkpoint
}
