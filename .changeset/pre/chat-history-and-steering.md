---
"@gugu/desktop": minor
"@gugu/web-host": minor
"@gugu/ui": minor
---

- New Features | Browse your sent messages with ↑ and ↓. Press Alt + Enter or ⌘ + Enter to steer the current task, interrupting only the foreground Shell command. | 用 ↑ 和 ↓ 找回之前发过的消息。按 Alt + Enter 或 ⌘ + Enter 引导当前任务，只打断前台 Shell 命令。
- Improvements | Double-click a chat title to rename it. Switch between pinned messages and background tasks without losing your place. | 双击会话标题即可改名。切换置顶消息和后台任务时保留阅读位置。
- Improvements | Watch the live waveform while recording a voice message. | 录制语音消息时，可以通过实时波形查看收音情况。
- Improvements | When older chat history is trimmed, pinned messages stay available and unused attachments are cleaned up. | 清理较早的聊天记录时，保留置顶消息，并回收不再引用的附件。
- Fixes | [Desktop] Fix stalled IM conversations after a message with an attachment but no text. | [Desktop] 修复聊天软件收到只有附件的消息后，后续消息可能无法处理的问题。
- Fixes | [Desktop] Subagents can use the connected server’s models with the same authorization as the main chat. | [Desktop] 修复主会话可用的服务器模型在子智能体中可能无法调用的问题。
