import { Kysely, PostgresDialect, sql } from 'kysely'
import type { Pool } from 'pg'
import { CoreError, dataContext } from '../../contracts/index.js'
import type { AgentSessionRepository } from './application.js'
import { asciiDecimalDigits, decimalDigitPattern } from '../../shared/unicode-decimal.js'
import { createSqlAgentSessionDirectoryReader } from './session-tools.js'

// 桌面历史、跳转和引用正文使用同一条展示消息条件，查询统一使用 m 作为消息别名。
export const desktopDisplayMessage = sql`m.role IN ('user','assistant')
  AND (m.content_json IS NULL OR m.role='user') AND m.canonical_batch_id IS NULL`

/** SQL 只访问指定 owner；SQLite 的 owner 存储采用 Core 既有的无连字符格式。 */
export function createSqlAgentSessionRepository(db: Kysely<any>, backend: 'postgres' | 'sqlite'): AgentSessionRepository {
  const ownerKey = (owner: string) => backend === 'sqlite' ? owner.replaceAll('-', '') : owner
  async function guarded<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation() }
    catch (error) {
      const e = error as { code?: string; message?: string }
      if (backend === 'sqlite' && e.code === 'SQLITE_ERROR' && /no such table: (?:agent_sessions|agent_messages)/.test(e.message ?? '')) throw new CoreError('schema_upgrade_required', 'Agent 会话数据表尚未初始化')
      throw error
    }
  }
  return {
    rename: (ownerId, sessionId, title) => guarded(async () => {
      const locked = backend === 'sqlite' ? 1 : true, owner = ownerKey(ownerId)
      const result = await sql<{ id: number; title: string; title_locked: boolean | number }>`UPDATE agent_sessions SET title=${title},title_locked=${locked} WHERE id=${sessionId} AND user_id=${owner} RETURNING id,title,title_locked`.execute(db)
      const row = result.rows[0]
      return row ? { id: Number(row.id), title: row.title, title_locked: Boolean(row.title_locked) } : null
    }),
    locate: (ownerId, messageId) => guarded(async () => {
      const owner = ownerKey(ownerId)
      const visible = backend === 'sqlite'
        ? sql`(s.source IS NULL OR s.source='web') AND ${desktopDisplayMessage}`
        : sql`m.content_json IS NULL AND m.role <> 'summary'`
      const result = await sql<{ id: number; session_id: number }>`SELECT m.id, m.session_id
        FROM agent_messages m JOIN agent_sessions s ON s.id=m.session_id
        WHERE m.id=${messageId} AND s.user_id=${owner} AND ${visible}`.execute(db)
      const row = result.rows[0]
      return row ? { id: Number(row.id), sessionId: Number(row.session_id) } : null
    }),
  }
}

/** 复用 Host 的 PG 连接池；池的关闭仍由 Host 管理。 */
export function createPostgresAgentSessionRepository(pool: Pick<Pool, 'query' | 'connect'>): AgentSessionRepository {
  return createSqlAgentSessionRepository(new Kysely<any>({ dialect: new PostgresDialect({ pool: pool as Pool }) }), 'postgres')
}

export function createPostgresAgentSessionDirectoryReader(pool: Pick<Pool, 'query' | 'connect'>,
  executionPhases?: Parameters<typeof createSqlAgentSessionDirectoryReader>[2]) {
  return createSqlAgentSessionDirectoryReader(new Kysely<any>({ dialect: new PostgresDialect({ pool: pool as Pool }) }), 'postgres', executionPhases)
}

export function createSqlAgentSessionSearchSources(db:Kysely<any>,backend:'postgres'|'sqlite') {
 const key=(raw:string)=>{const owner=dataContext(raw).ownerId;return backend==='sqlite'?owner.replaceAll('-',''):owner}
 function positive(value:unknown):number|null{
  let number:number
  if(typeof value==='number'&&Number.isFinite(value))number=Math.trunc(value)
  else if(typeof value==='boolean')number=Number(value)
  else if(typeof value==='string'&&new RegExp(`^[+-]?${decimalDigitPattern}+$`,'u').test(value.trim()))number=Number(asciiDecimalDigits(value.trim()))
  else return null
  return Number.isSafeInteger(number)&&number>0?number:null
 }
 return {
  async resolve(rawOwner:string,hit:{session_id?:unknown;message_id?:unknown;source_id?:unknown},signal?:AbortSignal){
   signal?.throwIfAborted();const owner=key(rawOwner)
   const owned=async(id:number)=>!!(await sql`SELECT 1 FROM agent_sessions WHERE user_id=${owner} AND id=${id}`.execute(db)).rows.length
   const direct=positive(hit.session_id)
   if(direct){const ok=await owned(direct);signal?.throwIfAborted();return ok?direct:null}
   let message=positive(hit.message_id),source=positive(hit.source_id)
   if(!message&&source){if(await owned(source)){signal?.throwIfAborted();return source}message=source}
   if(!message){signal?.throwIfAborted();return null}
   const result=await sql<{session_id:number}>`SELECT m.session_id FROM agent_messages m JOIN agent_sessions s ON s.id=m.session_id WHERE m.id=${message} AND s.user_id=${owner}`.execute(db)
   signal?.throwIfAborted();return result.rows[0]?Number(result.rows[0].session_id):null
  },
  async details(rawOwner:string,sessionIds:readonly number[],signal?:AbortSignal){
   signal?.throwIfAborted();const owner=key(rawOwner),ids=[...new Set(sessionIds)]
   if(ids.some(id=>!Number.isSafeInteger(id)||id<1)||ids.length>50)throw new CoreError('invalid_request','会话范围无效')
   if(!ids.length)return new Map<number,{title:string;summary:string;source:string|null;updated_at:string}>()
   const updated=backend==='postgres'?sql`to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US') || '+00:00'`:sql`CAST(updated_at AS TEXT)`
   const result=await sql<{id:number;title:string|null;summary:string|null;source:string|null;updated_at:string}>`
    SELECT id,title,summary,source,${updated} AS updated_at FROM agent_sessions
    WHERE user_id=${owner} AND id IN (${sql.join(ids)})
   `.execute(db)
   signal?.throwIfAborted()
   return new Map(result.rows.map(row=>[Number(row.id),{title:row.title||'未命名对话',summary:row.summary||'',source:row.source,updated_at:String(row.updated_at||'')}]))
  },
 }
}
