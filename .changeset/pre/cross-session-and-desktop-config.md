---
"@gugu/ui": patch
"@gugu/desktop": patch
"@gugu/web-host": patch
---

- New Features | The agent can read another conversation and send a message across sessions, with no confirmation gate and no forwarding depth limit. | Agent 可以跨会话读取并发送咕咕消息，不设确认门，也不限制转发深度。
- Improvements | The desktop client reads the official and development server addresses from one shared file, with environment variables taking priority. | 桌面端统一从一份配置读取官方与开发环境服务器地址，环境变量优先。
- Improvements | File library reference IDs are stored as readable paths so references stay meaningful. | 文件库引用 ID 改为可读路径，引用保持可识别。
- Fixes | Web clients no longer reject every cross-session send. | 修复 Web 端跨会话发送被一律拒绝的问题。
