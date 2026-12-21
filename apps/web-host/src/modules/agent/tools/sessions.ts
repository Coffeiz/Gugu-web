import type { Pool } from 'pg'
import type { SessionSearchPort } from '@gugu/core/tools'
import type { RunIdentity } from '@gugu/core/agent'
export { createAgentSessionSearchPort, createCoreAgentSessionSearchPort } from '@gugu/core/agent-sessions'

/** 将生产 Web RAG 会话搜索限制在 dispatch lease 的 owner 范围。 */
export function bindAgentSessionSearchOwner(port: SessionSearchPort, ownerId: string): SessionSearchPort {
 if(typeof ownerId!=='string'||!ownerId.trim())throw new TypeError('Agent RAG owner 身份无效')
 const expectedOwner=ownerId.toLowerCase()
 const assertOwner=(identity:RunIdentity,signal:AbortSignal)=>{
  signal.throwIfAborted()
  if(typeof identity?.ownerId!=='string'||identity.ownerId.toLowerCase()!==expectedOwner)throw new Error('Agent RAG 运行身份不匹配')
 }
 return {
  async search(identity,queries,mode,limit,signal){assertOwner(identity,signal);return port.search(identity,queries,mode,limit,signal)},
  async resolve(identity,hit,signal){assertOwner(identity,signal);return port.resolve(identity,hit,signal)},
 }
}
