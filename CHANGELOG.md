# Gugu · Changelog / 更新日志

[Gugu v1.x.x](CHANGELOG-v1.md) · [Gugu v0.x.x](CHANGELOG-v0.md)

The first entry covers the first 2.0 prerelease, `v2.0.0-beta.2`. It is still a prerelease; the stable 2.0 has not been released.

首篇记录 2.0 的第一个测试版 `v2.0.0-beta.2`。正式版尚未发布。

## [Unreleased]

## [2.0.0-beta.3] - 2026-12-23

### What's New

#### New Features

- Agent can delete files, folders and projects after confirmation; deleted desktop projects can be restored from the undo history together with their calendar events and project directory.

#### Improvements

- Share one master key derivation across the Web Host and SaaS Server so any passphrase works.

#### Fixes

- [Desktop] Show readable errors when listing or sending mail fails, with a retry action for mailbox-list failures, instead of an empty list or a raw transport error.
- [Desktop] Mail titles containing non-ASCII characters can now be searched by keyword.
- Improve the Gugu floating button icon contrast in dark mode.

### 更新内容

#### 新功能

- Agent 确认后可删除文件、文件夹与项目；桌面端删除的项目可在撤销记录中恢复，并一并还原关联日程与项目目录。

#### 改进

- 统一 Web Host 与 SaaS Server 的主密钥派生规则，任意口令均可使用。

#### 修复

- [Desktop] 邮件读取或发送失败时显示可读错误（邮件列表失败提供重试入口），不再只给空列表或原始传输错误。
- [Desktop] 支持按关键词搜索含非 ASCII 字符的邮件标题。
- 改善咕咕球在暗色模式下的图标辨识度。

## [2.0.0-beta.2] - 2026-12-21

### What's New

#### New Features

- **A shared foundation for desktop and web.** Gugu 2.0 moves the application backend from Python to Node.js and TypeScript. Both apps use the same Vue interface and share project logic, Agent tools, and permission checks. Each host handles its own storage and system integrations.
- **[Desktop] Work locally or sync with your own Web Host.** The Electron app uses SQLite so you can manage projects, files, and notes without a server. To sync across devices, enter your Web Host address and sign in with the same account you use in the browser. Enable automatic sync for projects, contacts, calendar events, regular notes, canvases, and scheduled task notifications. A separate setting controls whether personal memory and conversations sync.
- **[Web Host] Self-host in one container.** The Docker image bundles the Fastify server, admin console, PostgreSQL 19, and Redis. Choose an AMD64 or ARM64 image, including tar packages for NAS imports. Keep /data and /config across container replacements and check the [deployment guide](docs/ops/deploy.md) before migrating an existing database.
- **A working folder for every project.** Open a project to see its files alongside stages, tasks, and deadlines. Browse across projects in the file library or work in the current folder without leaving the project. Open a terminal in the project directory when you need command-line tools.
- **An Agent that works in your workspace.** Ask Gugu to organize files, write documents, turn notes into tasks, or update your calendar. Open the resulting items from cards in GuguChat to inspect the changes and keep editing.
- **Read, select, and revise.** Select a passage in the Markdown preview and ask Gugu for a revision with the source reference attached. Link notes to projects, files, and events with @ mentions, or arrange related ideas and images on the canvas.
- **Image generation.** Connect MiniMax-H3-Image or Seedream through Volcengine Ark. Ask Gugu to create images from text or edit reference images from chat attachments or files in your workspace. Preview the results in chat or find them in your personal Downloads folder.
- **Hand work across conversations.** Gugu can find your other sessions, read selected messages, and send a request to an eligible conversation. The receiving chat identifies the Agent message and links back to its source. Repeated sends of the same text between the same sessions are deduplicated for ten minutes.
- **Choose your own models.** Set separate models for chat, speech recognition and image generation, from your own settings or from Web Host admin presets, including on a connected desktop. Adjust reasoning effort on supported chat models.

#### Improvements

- **File browsing and previews.** Switch between grid and list views, move through images in a folder or chat, and scroll wide tables horizontally without shifting the rest of a document. On macOS and Windows, drag multiple selected files directly into other apps.
- **Messaging and extensions.** Connect QQ, WeChat, Feishu, or Telegram. Verified owners share the main workspace tool policy across private and group chats. Extend the Agent with skills and MCP tools, or schedule recurring tasks.
- **[Desktop] Importing from 1.7.13.** Archives exported with or without files retain messages and drafts. The importer skips unsupported attachments, legacy file library records, and skill records. Keep the original archive and files until you verify the import.
- [Web Host] Registration emails now highlight the verification code and use the updated Gugu logo.
- Onboarding now shows smoother project, calendar and chat demos with layouts tailored to each platform.
- [Web Host] Admin model credentials are encrypted at rest. Self-hosted users no longer have six-hour or weekly model quotas.

#### Fixes

- [Desktop] Appearance preferences are saved locally when cloud sync is unavailable on your plan.
- Retry the latest failed chat message without losing your draft.

### 更新内容

#### 新功能

- **桌面端与 Web 端共用一套架构。** 2.0 将应用后端从 Python 迁移到 Node.js 和 TypeScript。两端共用 Vue 界面、项目管理逻辑、Agent 工具和权限校验，由各端分别负责数据存储和系统集成。
- **[Desktop] 本地工作与跨端同步。** Electron 桌面端使用 SQLite 在本机保存工作空间记录，无需搭建服务器就能管理项目、文件和笔记。如需连接自建 WebHost，选择「自定义服务器」，填入服务器地址，用与网页端相同的账号登录。开启自动同步后，项目、联系人、日历活动、普通笔记、画布和定时任务通知会在两端同步。个人记忆与对话可单独开启同步。
- **[Web Host] 单容器自部署。** Docker 镜像集成 Fastify 服务、管理后台、PostgreSQL 19 和 Redis，提供 AMD64 和 ARM64 版本，支持在 NAS 上导入 tar 包。重建容器时请保留 /data 和 /config，迁移已有数据库前请先阅读[部署手册](docs/ops/deploy.md)。
- **每个项目都有自己的工作目录。** 打开项目就能同时查看工作文件、制作阶段、待办和截止日期。可以在文件库跨项目整理素材，也可以留在项目编辑卡里操作当前目录。需要命令行时，终端可以直接在项目目录启动。
- **让 Agent 直接参与工作。** 咕咕可以整理文件、编写文档、把笔记拆成待办，或更新日程。从 GuguChat 的对象卡片打开对应内容，就能检查结果并接着编辑。
- **从阅读到修改。** 在 Markdown 预览中选中一段文字，即可带着原文引用向咕咕提出修改。笔记支持用 @ 关联项目、文件和日程，也可以在画布上用便签、图片和连线梳理思路。
- **生图模型支持。** 新增 MiniMax-H3-Image 和火山引擎方舟 Seedream 支持。可以直接描述想要的画面，也可以用会话附件或工作空间中的图片作为参考，让咕咕按要求修改。生成的图片可在对话中预览，并自动保存到个人文件的「下载」目录。
- **跨会话协作。** 咕咕可以查找你的其他会话、读取指定消息，并向可接收消息的会话发送请求。接收方会标明咕咕消息的来源，点击即可返回原会话。同一来源向同一目标重复发送相同内容，十分钟内只投递一次。
- **选择自己的模型。** 对话、语音转写和生图可分别配置模型，可选个人设置或 Web Host 管理员预设，连接 Web Host 的桌面端同样适用。支持的对话模型还可以调节思考强度。

#### 改进

- **文件浏览与预览。** 文件库支持网格与列表切换，图片可在同一目录或会话内连续翻看。宽表格可单独横向滚动，正文保持原位。macOS 和 Windows 支持多选文件后直接拖到其他应用。
- **消息接入与扩展。** 支持 QQ、微信、飞书和 Telegram。已验证的主人在私聊、群聊和工作空间主会话中共用工具权限策略。可以通过技能和 MCP 扩展咕咕的能力，也可以用定时任务安排周期性工作。
- **[Desktop] 从 1.7.13 导入数据。** 无论导出时是否包含文件，导入时都会保留消息和草稿，跳过不支持的附件、旧版文件库和技能记录。请保留原始归档和文件，直到确认导入结果。
- [Web Host] 注册邮件突出显示验证码，并使用新版咕咕标识。
- 新手引导更新项目、日历和聊天演示，画面适配桌面端与网页版。
- [Web Host] 管理员配置的模型凭据加密保存。自部署用户不再受六小时和每周模型额度限制。

#### 修复

- [Desktop] 账号没有云同步权益时，配色等通用设置仍可保存在本机。
- 重试最近一条发送失败的消息时，输入框里的草稿会保留。
