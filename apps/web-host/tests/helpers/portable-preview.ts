import type { Pool } from 'pg'
import { initializeTestDatabase } from './postgres.js'

/** 同时准备两个用户，使用不同的数据量检测越权统计。从未发出的草稿不计入导出。 */
export async function seedPreview(pool: Pool, owner: string, other: string) {
  await initializeTestDatabase(pool, owner, other)
  await pool.query("INSERT INTO files(user_id,display_name,ext,path,size_bytes) VALUES ($1,'文件','txt','synthetic.txt',999)", [other])
  await pool.query("INSERT INTO clients(user_id,name,notes,created_at) VALUES ($1,'合成联系人','',now())", [owner])
  const messages: number[] = []
  for (const user of [owner, other]) {
    const session = (await pool.query("INSERT INTO conversation_sessions(user_id,source) VALUES ($1,'web') RETURNING id", [user])).rows[0].id
    const message = (await pool.query("INSERT INTO conversation_messages(session_id,conversation_seq,role,content) VALUES ($1,1,'user','合成消息') RETURNING id", [session])).rows[0].id
    messages.push(message)
    await pool.query(`INSERT INTO conversation_pending_queues(user_id,queue_id,session_id,items) VALUES ($1,'pending',$2,$3)`,
      [user, session, JSON.stringify([{ attachments: [{ attach_id: 'pending-' + user }] }])])
    await pool.query(`INSERT INTO chat_attachments(attach_id,user_id,storage_key,state,message_id,size) VALUES
      ('sent-' || $1::uuid::text,$1,'synthetic-sent','attached',$2,3),
      ('pending-' || $1::uuid::text,$1,'synthetic-pending','draft',NULL,5),
      ('unused-' || $1::uuid::text,$1,'synthetic-unused','draft',NULL,999)`, [user, message])
  }
  const entry = (await pool.query(`INSERT INTO memory_entries
    (owner_user_id,platform,bot_id,scope_type,scope_id,entry_key,kind,content_hash,active,created_at,updated_at)
    VALUES ($1,'qq','1','owner','synthetic','synthetic','fact','synthetic',true,now(),now()) RETURNING id`, [owner])).rows[0].id
  await pool.query('INSERT INTO memory_sources(entry_id,message_id,created_at) VALUES ($1,$2,now()),($1,$3,now())', [entry, ...messages])
  await pool.query("INSERT INTO chat_attachments(attach_id,user_id,storage_key,state,message_id,size) VALUES ('foreign',$1,'foreign','attached',$2,444)", [owner,messages[1]])
  return messages[0]
}
