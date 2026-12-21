import { sessionTables } from '../../migrations/0080_agent_sessions.js'

/** 仅用于独立测试夹具。共享子 Agent 建表语句也被 0073 使用，必须保留原始校验和。 */
export function sessionFixtureSql(ddl: string): string {
  return ddl.replace(/\b[a-z_]+\b/gu, name => sessionTables[name] ?? name)
}
