import type { RelayReport } from '@gugu/model-gateway'
import type { PoolClient } from 'pg'
import type { RunIdentity, Usage } from '@gugu/core/agent'

/** 仅由服务端已认证的模型与运行配置构造，不能直接采用请求体。 */
export interface AgentUsageConfig {
  model: string
  provider: string
  isByok: boolean
}

function count(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > 2147483647) throw new TypeError('Agent 用量无效')
  return value
}

function roundStats(rounds: readonly Readonly<Record<string, string | number | null>>[], input: number, read: number, write: number) {
  let fresh = 0, cached = 0, written = 0, cold = 0, warmInput = 0, warmRead = 0
  for (const round of rounds) {
    const f = count(Number(round.input ?? 0)), r = count(Number(round.cache_read ?? 0)), w = count(Number(round.cache_write ?? 0))
    fresh += f; cached += r; written += w
    const total = f + r + w
    if (total > 0) {
      if (r * 100 < total) cold++
      else { warmInput += total; warmRead += r }
    }
  }
  return rounds.length && fresh === input && cached === read && written === write
    ? { cold_calls: cold, warm_input: warmInput, warm_read: warmRead } : null
}

export interface AgentUsageLabels {
  scenario: 'chat' | 'reflection' | 'compaction'
  source: 'web' | 'feishu' | 'qq' | 'wechat' | 'telegram'
}

/** 调用方负责与终态 checkpoint 和历史写入同事务提交，并通过 RunStore CAS 防重放。 */
export async function recordAgentUsage(
  client: PoolClient, identity: RunIdentity, usage: Usage, config: AgentUsageConfig,
  rounds: readonly Readonly<Record<string, string | number | null>>[], toolsUsed: readonly string[],
  labels: 'chat' | 'scheduled' | 'reflection' | 'desktop' | 'desktop_estimated' | AgentUsageLabels = 'chat',
  report?: RelayReport,
): Promise<{ input: number; output: number }> {
  const desktop = labels === 'desktop' || labels === 'desktop_estimated'
  const scenario = typeof labels === 'string' ? desktop ? 'chat' : labels : labels.scenario
  const source = typeof labels === 'string' ? (labels === 'scheduled' ? null : desktop ? labels : 'web') : labels.source
  const sessionless = labels === 'scheduled' || desktop
  const input = count(usage.input), output = count(usage.output)
  const read = count(usage.cacheRead), write = count(usage.cacheWrite)
  if (!config.model || !config.provider || typeof config.isByok !== 'boolean') throw new TypeError('Agent 记账配置无效')
  const owner = await client.query(
    sessionless
      ? 'SELECT 1 FROM users u WHERE u.id = $1 FOR UPDATE OF u'
      : `SELECT 1 FROM users u
      JOIN agent_sessions s ON s.user_id = u.id WHERE u.id = $1 AND s.id = $2 FOR UPDATE OF u`,
    sessionless ? [identity.ownerId] : [identity.ownerId, identity.sessionId],
  )
  if (!owner.rows[0]) throw new Error(sessionless ? '账号不存在' : 'Agent 会话不存在')
  if (!report && !(input || output || read || write)) return { input, output }
  const stats = roundStats(rounds, input, read, write)
  await client.query(`INSERT INTO agent_usage (user_id, session_id, tokens_in, tokens_out, cache_read, cache_write,
    cache_round_stats, model, provider, is_byok, tools_used, scenario, input_source, created_at${report ? ', relay_call_id, relay_report' : ''})
    VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11::jsonb,$12,$13,clock_timestamp()${report ? ', $14, $15::jsonb' : ''})
    ${report ? 'ON CONFLICT (user_id, relay_call_id) WHERE relay_call_id IS NOT NULL DO NOTHING' : ''}`,
  [identity.ownerId, sessionless ? null : identity.sessionId, input, output, read, write, stats ? JSON.stringify(stats) : null,
    config.model, config.provider, config.isByok, toolsUsed.length ? JSON.stringify(toolsUsed) : null,
    scenario, source, ...(report ? [report.callId, JSON.stringify({
      status: report.status, bytes: report.bytes, input: report.usage.input, output: report.usage.output,
      ...report.details,
    })] : [])])
  return { input, output }
}
