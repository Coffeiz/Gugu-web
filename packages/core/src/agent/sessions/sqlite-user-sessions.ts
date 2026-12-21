import { sql } from 'kysely'

export const desktopArchiveImportMethod = 'data-portability.desktop.import-record'

// 旧桌面归档把子运行写成 web 会话。需同时匹配导入回执和内部委派锚点。
// 显式绑定与外层相同的用户，让 SQLite 每条语句只构建一次导入 ID 集合。
// 部分回执没有 targetId，IN 未命中时的 NULL 应视为未导入。
export function sqliteUserSessionFilter(owner: string) {
  return sql<boolean>`
  s.source IS NOT 'subagent'
  AND NOT (
    s.source IS 'web' AND s.title IS '内部搜索任务' AND s.title_locked IS 1
    AND EXISTS (
      SELECT 1 FROM conversation_messages AS seed
      WHERE seed.session_id=s.id AND seed.conversation_seq=1
        AND seed.role='user' AND seed.content='子 Agent 委派'
    )
    AND COALESCE(s.id IN (
      SELECT json_extract(receipt.result_json,'$.targetId')
      FROM core_operation_receipts AS receipt
      WHERE receipt.owner_id=${owner} AND receipt.method=${desktopArchiveImportMethod}
    ), 0)
  )`
}
