<div align="center">

<img src="apps/ui/public/brand/bird-colored.svg" width="112" alt="Gugu">

# 咕咕 Gugu

### 一个原生支持 AI Agent 的开源个人工作空间

每个项目都有独立目录，让 AI 帮你整理文件、记录想法、跟进任务。

[![Desktop: macOS and Windows](https://img.shields.io/badge/Desktop-macOS%20%C2%B7%20Windows-625657?style=flat-square)](https://github.com/Coffeiz/Gugu-web/releases)
[![Self-host: Docker](https://img.shields.io/badge/Self--host-Docker-54728a?style=flat-square&logo=docker&logoColor=white)](docs/quick-deploy.md)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-55796b?style=flat-square)](LICENSE)

[官网](https://www.gugugu.site) · [下载](https://github.com/Coffeiz/Gugu-web/releases) · [自部署](docs/quick-deploy.md) · [文档导航](docs/OVERVIEW.md) · [English](README.md)

</div>

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="工作台全景"><br>
  <sub>图片占位 · 工作台全景</sub>
</p>

## 功能一览

<table>
  <tr>
    <td width="33%" valign="top"><strong>项目看板</strong><br>阶段、待办、进度与独立项目目录</td>
    <td width="33%" valign="top"><strong>文件管理</strong><br>网格与列表、批量操作、桌面拖放</td>
    <td width="33%" valign="top"><strong>文件预览</strong><br>图片连看、音视频、Markdown 选区修改与 Mermaid 图表</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>笔记</strong><br>Markdown 编辑，@ 引用项目、文件和日程</td>
    <td width="33%" valign="top"><strong>无限画布</strong><br>用便签、图片和连线整理灵感</td>
    <td width="33%" valign="top"><strong>日历与提醒</strong><br>项目节点、日程活动与截止提醒</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>工作空间 Agent</strong><br>整理文件、更新项目、跨会话协作</td>
    <td width="33%" valign="top"><strong>搜索与记忆</strong><br>全文检索、相似图搜索、知识库与长期记忆</td>
    <td width="33%" valign="top"><strong>模型与多媒体</strong><br>自带密钥（BYOK）、语音转写与图片生成</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>自动化与扩展</strong><br>定时任务、自定义 Skills 与 MCP 工具</td>
    <td width="33%" valign="top"><strong>终端与命令行</strong><br>绑定项目工作目录、交互终端与咕咕 CLI</td>
    <td width="33%" valign="top"><strong>即时通讯</strong><br>QQ、微信、飞书与 Telegram 接入</td>
  </tr>
</table>

部分功能取决于运行平台、模型配置和工作区权限。

## 打开一个项目，就能回到工作的现场

无论是一份插画委托、一支动画短片、一款独立游戏，还是一本正在创作的小说，每个项目都可以有自己的工作目录和制作计划。

- **工作文件** — 工程源文件、参考素材、草稿和交付物。
- **工作记录** — 创作灵感、需求说明和修改意见。
- **制作进度** — 当前阶段、已完成的任务和接下来要做的事。
- **时间安排** — 制作周期、阶段节点和交付日期。

同时推进多个项目时，打开项目编辑卡，对照待办找到上次用的文件，就能接着做下去。

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="项目编辑卡动图 · 切换项目，查看阶段、待办和文件目录"><br>
  <sub>图片占位 · 项目编辑卡动图 · 切换项目，查看阶段、待办和文件目录</sub>
</p>

## 像使用文件管理器一样管理项目

咕咕内置了文件管理器。你可以在文件库中浏览和整理全部资料，也可以直接在项目编辑卡中管理当前项目的文件。

| 文件库 | 项目工作区 |
| --- | --- |
| 浏览个人文件与各个项目的资料 | 专注于当前项目的工程和素材 |
| 跨目录查找和复用文件 | 对照制作进度打开对应文件 |
| 多选图片、视频和文档，批量复制或移动 | 在项目目录、个人文件和已授权的工作区之间切换 |

用网格挑选参考图，用列表核对文件大小和修改时间。打开预览就能连续翻看同目录的图片。

桌面端可以关联已有工作目录，也支持把多个文件一起拖到其他应用。继续使用你熟悉的创作软件，让咕咕负责组织工作。

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="文件库与项目编辑卡并排展示"><br>
  <sub>图片占位 · 文件库与项目编辑卡并排展示</sub>
</p>

## 读到哪里，就在哪里提出修改

审阅咕咕写的文档时，直接看排好版的内容。Markdown 文件默认以预览模式打开，正文居中，段落和标题留出清晰的间距。宽表格可以单独横向滚动，读完一行也不会把整篇文档带偏。

**选中一段文字，点击「提出修改」。** 咕咕会把选中的原文和来源文件一起带入聊天草稿。补一句你想怎么改，再发送。无需复制整段文字、粘贴文件路径，或重新解释你指的是哪一段。

想自己改几个字？在可编辑的文档里切换到源码，改完再回到预览检查排版。

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="在 Markdown 预览中选中文字并向咕咕提出修改"><br>
  <sub>动图占位 · 选中原文 → 提出修改 → 在 GuguChat 中补充要求</sub>
</p>

## 让 AI 接手重复的整理工作

选中项目工作区，告诉咕咕你的整理习惯和交付要求。Agent 可以直接读写项目文件、更新任务和日程。

- **整理新素材** — 按用途建立目录，分类、重命名或复制文件。只处理新增素材，保留已有工程引用的文件位置。
- **安排制作计划** — 根据需求和交付日期拆分阶段与待办，为审阅和修改留出时间。
- **记录灵感** — 把对话里一闪而过的想法写进笔记，关联到正在做的项目。
- **准备交付** — 对照需求检查交付目录，列出缺项，写一份给客户看的交付说明。

在 GuguChat 里，点击回复中的**对象卡片**就能打开对应的项目、文件或笔记，接着编辑。需要梳理进度或比较数据时，Agent 还可以用**智能视图**展示时间线和可筛选的图表。

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="GuguChat 整理文件，文件库同步展示结果"><br>
  <sub>图片占位 · GuguChat 整理文件，文件库同步展示结果</sub>
</p>

## 让想法和修改意见能找回原稿

随手记下灵感，或让咕咕把对话里的决定整理成笔记。用 Markdown 记录细节，通过 `@` 引用项目、文件或日历活动。复查修改意见时，可以从笔记直接打开对应文件。

需要比较多个创作方向时，把参考图、便签和项目放在无限画布上，按自己的思路排列和连接。

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="笔记引用与画布参考图"><br>
  <sub>图片占位 · 笔记引用与画布参考图</sub>
</p>

## 一眼看出哪些项目撞了档期

日历将不同项目的阶段节点、交付日期和日常安排放在一起。提前设置提醒，把需要定期重复的工作交给定时任务。离开电脑后，也可以通过 QQ、微信、飞书或 Telegram 记录想法、查询进度。各平台的功能和权限差异见[渠道说明](docs/agent/08-CHANNELS.md)。

## 内置的 Agent Harness 如何工作

即使没有配置 AI 模型，也可以独立管理项目和文件。接入模型后，咕咕为 Agent 提供操作这些项目的工具，让你能在熟悉的界面里接手它的工作。

- **上下文与记忆** — 选择工作区，查找已有资料，延续之前的讨论和决定。[上下文](docs/agent/04-CONTEXT-ENGINEERING.md) · [记忆](docs/agent/07-MEMORY-AND-REFLECTION.md)
- **工具与技能** — 将常用步骤写成可复用的技能，接入 MCP 服务，或将子任务委派出去。[工具与技能](docs/agent/05-TOOLS-AND-SKILLS.md)
- **模型与权限** — 使用自己的 API 密钥或服务器配置的模型。语音和生图能力取决于供应商。文件访问受工作区权限约束，Shell 执行遵循宿主沙盒策略。

## 快速开始

1. **桌面端** — 在[版本发布页](https://github.com/Coffeiz/Gugu-web/releases)选择 macOS 或 Windows 安装包。打开本地工作空间，创建第一个项目。
2. **自部署** — 如果希望在浏览器里使用咕咕，按 [Docker 快速部署指南](docs/quick-deploy.md)操作。已有实例升级前先看[备份与升级说明](docs/ops/deploy.md)。
3. **配置 AI（可选）** — 接入模型后，在 GuguChat 中选择项目工作区，指定要处理的目录和任务。

## 架构与文档

桌面端使用 Electron 和本地 SQLite，自部署 Web 端使用 Fastify、PostgreSQL 与 Redis。两端共享 Vue 工作台和 TypeScript Core。用户通过界面、Agent 通过授权工具操作同一份项目数据。

[Agent 指南](docs/agent/00-INDEX.md) · [架构总览](docs/architecture/monorepo.md) · [桌面开发](apps/desktop/README.md) · [Web Host 开发](apps/web-host/README.md) · [CLI](packages/cli/README.md) · [更新日志](CHANGELOG.md)

[隐私政策](docs/legal/zh/privacy.md) · [用户协议](docs/legal/zh/terms.md) · [Apache 2.0](LICENSE)

## 参与贡献

欢迎提交 [Issue](https://github.com/Coffeiz/Gugu-web/issues) 或 Pull Request。报告问题时请附上复现步骤，先从截图与日志中移除凭据和隐私数据。

[邮件](mailto:coffeiz216@gmail.com) · [个人主页](https://coffeiz.space)

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="QQ 群二维码"><br>
  <sub>图片占位 · QQ 群二维码</sub>
</p>
