import type { RelayReport } from '@gugu/model-gateway'
import type { Pool } from 'pg'
import { withPostgresTransaction } from '@gugu/database/postgres/transaction'
import { recordAgentUsage, type AgentUsageConfig } from '../agent/run/usage.js'
import type { Usage } from '@gugu/core/agent'

/** 响应结束后才获取连接，历史用量不参与请求决策。 */
export async function recordDesktopPlatformUsage(
  pool: Pick<Pool, 'connect'>, ownerId: string, config: Pick<AgentUsageConfig, 'model' | 'provider'>,
  usage: Usage, estimated = false, report?: RelayReport,
) {
  await withPostgresTransaction(pool, client => recordAgentUsage(
    client, { ownerId, sessionId: '', runId: '' }, usage, { ...config, isByok: false },
    [], [], estimated ? 'desktop_estimated' : 'desktop', report,
  ))
}
