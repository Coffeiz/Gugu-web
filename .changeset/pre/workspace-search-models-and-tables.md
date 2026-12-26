---
"@gugu/desktop": minor
"@gugu/web-host": minor
"@gugu/ui": minor
---

- New Features | Reference existing notes on the canvas and jump back to the original. | 在画布上引用已有笔记，点击即可回到原文。
- New Features | Connect OpenCode as a model provider and use web search on supported models. | 模型提供商新增 OpenCode，支持的模型可使用联网搜索。
- Improvements | Keep chatting on text-only models. A notice explains when switching models may share earlier images. | 切换到纯文本模型后可继续聊天。切换模型可能发送历史图片时会显示提示。
- Improvements | Global search, @ mentions and canvas search now group and sort results consistently. | 全局搜索、@ 引用和画布搜索采用一致的结果分组和排序。
- Improvements | [Desktop] Before upgrading, finish pending IM replies and [back up your data](https://github.com/Coffeiz/gugu-workspace/blob/v2.0.0-beta.3/apps/desktop/README.md). Some accounts may need to reconnect. | [Desktop] 升级前请处理待回复的 IM 消息并[备份数据](https://github.com/Coffeiz/gugu-workspace/blob/v2.0.0-beta.3/apps/desktop/README.md)，部分账号可能需要重新连接。
- Fixes | Keep selected table cells visible across dark and light rows in Markdown notes. | 修复 Markdown 表格深色行看不清选区的问题，跨行拖选时高亮保持连贯。
- Fixes | Fix occasional freezes when placing files on the canvas and stale search results in large chat histories. | 修复拖入文件时画布偶发卡住，以及会话记录较多时检索结果未及时更新的问题。
- New Features | [Desktop] Right-click a local file in chat to open its containing folder. | [Desktop] 在聊天中右键点击本机文件，可打开所在文件夹。
- Improvements | Gugu can read long notes and files in sections and use line numbers to pinpoint edits. | 咕咕可以分段读取长笔记和文件，按行号定位需要修改的内容。
- Improvements | [Desktop] Check macOS privacy permissions in settings. Connection errors now distinguish blocked local network access from an unreachable server. | [Desktop] 在设置中查看 macOS 隐私权限。连接失败时可区分本地网络权限受限和服务器无法访问。
- Improvements | [Desktop] Copy all displayed logs at once when troubleshooting. | [Desktop] 排查问题时，可以一键复制当前显示的全部日志。
- Improvements | Calendar cells and tables keep their original colors under hover and selection highlights. | 日历和表格在悬停或选中时保留原来的底色，更容易辨认日期和行列。
- Improvements | Gugu now groups tool results by field and leaves out internal details so it has less to read in long tasks. | 咕咕按字段读取工具结果，省去内部记录信息，减少长任务占用的对话空间。
- Improvements | Desktop and Web Host now use the same connection rules for chat, transcription and image generation. | 桌面端和 Web Host 统一了对话、语音转写和生图的模型连接规则。
- Fixes | Gugu skips built-in skills when none of their tools are available in the current environment. | 修复当前环境缺少所需工具时，咕咕仍可能选用对应内置技能的问题。
- Fixes | Follow links to projects, calendar events and canvases from notes, including read-only previews. | 修复笔记里的项目、日程和画布链接在编辑或只读预览时无法跳转的问题。
- Fixes | [Desktop] Files dropped onto the canvas now respect your preview window preference. The preview no longer flashes white in dark mode. | [Desktop] 拖到画布的文件会按偏好打开预览，深色模式下独立预览窗口顶部不再闪白。
- Fixes | [Desktop] If an old sign-in session cannot be decrypted, Gugu backs it up and returns to the sign-in screen. | [Desktop] 旧登录会话无法解密时，咕咕会先备份，再返回登录页。
