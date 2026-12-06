import { sql } from 'kysely'

export const desktopArchiveImportMethod = 'data-portability.desktop.import-record'

// 旧桌面归档把子运行写成 web 会话。需同时匹配导入回执和内部委派锚点。
export const sqliteUserConversation = sql<boolean>`
  s.source IS NOT 'subagent'
  AND NOT (
    s.source IS 'web' AND s.title IS '内部搜索任务' AND s.title_locked IS 1
    AND EXISTS (
      SELECT 1 FROM conversation_messages AS seed
      WHERE seed.session_id=s.id AND seed.conversation_seq=1
        AND seed.role='user' AND seed.content='子 Agent 委派'
    )
    AND EXISTS (
      SELECT 1 FROM core_operation_receipts AS receipt
      WHERE receipt.owner_id=s.user_id AND receipt.method=${desktopArchiveImportMethod}
        AND json_extract(receipt.result_json,'$.targetId')=s.id
    )
  )`
