---
"@gugu/desktop": patch
"@gugu/web-host": patch
---

- Fixes | [Desktop] Show readable errors when listing or sending mail fails, with a retry action for mailbox-list failures, instead of an empty list or a raw transport error. | [Desktop] 邮件读取或发送失败时显示可读错误（邮件列表失败提供重试入口），不再只给空列表或原始传输错误。
- Fixes | [Desktop] Mail titles containing non-ASCII characters can now be searched by keyword. | [Desktop] 支持按关键词搜索含非 ASCII 字符的邮件标题。
