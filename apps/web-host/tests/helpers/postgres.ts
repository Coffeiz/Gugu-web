import assert from 'node:assert/strict'
import type { Pool } from 'pg'
import { migratePostgres } from '@gugu/database/postgres'

/** 只允许测试显式创建的独立 schema。通过正式迁移建立约束和默认值。 */
export async function initializeTestDatabase(pool: Pool, ...owners: string[]) {
  const { rows: [row] } = await pool.query('SELECT current_schema() AS name')
  assert.match(row.name, /^[a-z][a-z_0-9]*_[a-f0-9]{32}$/)
  const result = await migratePostgres(pool, 'apply')
  for (const [index, owner] of owners.entries()) {
    await pool.query(`INSERT INTO users (id, username, email, hashed_password, is_active, account_status, timezone)
      VALUES ($1, $2, $3, 'synthetic-hash', true, 'active', 'UTC')`,
    [owner, `synthetic_${index}`, `synthetic_${index}@example.invalid`])
  }
  return result
}

export async function insertTestMcpServer(pool: Pool, owner: string, server: string) {
  await pool.query(`INSERT INTO user_mcp_servers(id,user_id,name,endpoint,encrypted_endpoint,endpoint_nonce,encrypted_endpoint_key,endpoint_key_version,command,
    encrypted_headers,headers_nonce,encrypted_headers_key,headers_key_version,encrypted_query_params,query_params_nonce,encrypted_query_params_key,query_params_key_version,
    encrypted_credentials,credentials_nonce,encrypted_credentials_key,credentials_key_version,credential_slots,enabled,timeout_seconds,tool_allowlist,created_at,updated_at)
    VALUES($1,$2,'synthetic','','','','',1,'','','','',1,'','','',1,'','','',1,'[]',true,30,'[]',now(),now())`,[server,owner])
}
