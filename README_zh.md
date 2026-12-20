<div align="center">

<img src="apps/ui/public/brand/bird-colored.svg" width="112" alt="Gugu">

# 咕咕 Gugu

### 本地优先，内置 AI Agent 的开源个人工作空间。

项目、文件、笔记和 AI 记忆都可以保存在自己的电脑上，按需开启自部署同步。

[![Desktop: macOS and Windows](https://img.shields.io/badge/Desktop-macOS%20%C2%B7%20Windows-625657?style=flat-square)](https://github.com/Coffeiz/gugu-workspace/releases)
[![Self-host: Docker](https://img.shields.io/badge/Self--host-Docker-54728a?style=flat-square&logo=docker&logoColor=white)](docs/quick-deploy.md)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-55796b?style=flat-square)](LICENSE)

[官网](https://www.gugugu.site) · [下载](https://github.com/Coffeiz/gugu-workspace/releases) · [自部署](docs/quick-deploy.md) · [文档导航](docs/OVERVIEW.md) · [English](README.md)

</div>

<p align="center">
  <img src="docs/assets/workspace-zh.png" width="100%" alt="咕咕工作台中的项目看板、日历和 Markdown 文件预览">
</p>

## 功能一览

<table>
  <tr>
    <td width="33%" valign="top"><strong>项目看板</strong><br>阶段、待办、进度与独立项目目录</td>
    <td width="33%" valign="top"><strong>本地文件管理</strong><br>关联已有目录、网格与列表、批量操作和桌面拖放</td>
    <td width="33%" valign="top"><strong>文件预览</strong><br>图片连看、音视频、Markdown 选区修改与 Mermaid 图表</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>笔记</strong><br>Markdown 编辑，@ 引用项目、文件和日程</td>
    <td width="33%" valign="top"><strong>无限画布</strong><br>用便签、图片和连线整理灵感</td>
    <td width="33%" valign="top"><strong>日历与提醒</strong><br>项目节点、日程活动与截止提醒</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>工作空间 Agent</strong><br>整理文件、更新项目、跨会话协作</td>
    <td width="33%" valign="top"><strong>搜索与记忆</strong><br>全文检索、相似图搜索、知识库与本地长期记忆</td>
    <td width="33%" valign="top"><strong>模型与多媒体</strong><br>本地模型、自备密钥（BYOK）、语音转写与图片生成</td>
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
  <img src="docs/assets/project-zh.gif" width="100%" alt="在项目编辑卡选择联系人、修改并拖动阶段，从网格切换到列表并展开文件夹">
</p>

## 从整理文件到审阅内容，让咕咕接手重复的工作

在**文件库**里跨项目查找、批量整理素材，或在**项目编辑卡**里对照进度打开工作文件。桌面端还能关联已有目录，把多个文件直接拖进创作软件。

预览时可以连续翻看同一目录的图片，也可以直接阅读排版后的 Markdown。选中一段文字，点击**「提出修改」**，原文和文件引用就会带入 GuguChat。你可以请咕咕修改这段话，或让它把需求拆成待办，估算每项工作需要的时间。

咕咕能用**智能视图**展示工时分配和时间线。需要整理交付物时，也可以让它归类素材、检查缺项，再从回复里的**对象卡片**打开对应的文件或目录。

<p align="center">
  <img src="docs/assets/workflow-zh.gif" width="100%" alt="打开项目说明，选中首页需求并点击提出修改，在独立的 GuguChat 大窗中查看工时分配图">
</p>

## 把灵感、修改意见和交期放回项目里

- **笔记与画布** — 在笔记里用 `@` 引用项目、文件或日历活动，复查意见时直接打开原稿。需要比较创作方向时，把参考图和便签放到画布上并排看。
- **日历与提醒** — 在同一张日历上查看各项目的阶段节点和交付日期，提前发现档期冲突。设好提醒，把重复工作交给定时任务。
- **离开电脑后** — 通过 QQ、微信、飞书或 Telegram 记录想法、查询进度。详见[渠道说明](docs/agent/08-CHANNELS.md)。

<p align="center">
  <img src="docs/assets/planning-zh.gif" width="100%" alt="从灵感笔记打开品牌视觉画布，查看封面修改意见，再跳到日历确认交付时间">
</p>

## 认识咕咕，你的工作空间 Agent

咕咕擅长把项目、文件、笔记和日程串起来，比如从笔记里的修改意见中提取待办，加入项目计划，再把交付日期写进日历。它也能编写代码、使用终端，不过编程并非它的强项。

- **接着上次的工作继续。** 咕咕会结合当前工作区、对话历史、附件和工具结果理解任务。长对话可以压缩成摘要，换个会话也能在授权范围内查找之前的讨论。
- **记住你的工作习惯。** 长期记忆能保留你常用的文件命名方式、交付偏好等信息。需要核对原始要求时，咕咕还可以从知识库中检索相关文档。
- **在群里知道谁在和谁说话。** 咕咕会结合发言人和引用关系理解消息。开启群聊自动回复后，它可以等讨论暂歇，再根据后续消息判断是否需要回答。群规和个人偏好分开记，普通群成员不会继承你的工作空间权限。

想让咕咕按你的方式做事？可以把常用流程写成[技能](docs/agent/05-TOOLS-AND-SKILLS.md)，通过 MCP 接入其他工具，或把子任务交给其他 Agent。想了解更多，参见[上下文](docs/agent/04-CONTEXT-ENGINEERING.md)、[记忆与反思](docs/agent/07-MEMORY-AND-REFLECTION.md)和[群聊回复机制](docs/agent/12-GROUP-AUTO-REPLY-ALGORITHM.md)。

## 你的工作空间，保存在自己的电脑上

桌面端无需注册账号或部署服务器。即使不配置 AI 模型，你也可以管理项目、整理文件、写笔记和安排日程。

- **文件留在原处。** 直接关联已有的项目目录，继续用熟悉的创作软件编辑工程和素材，无需先上传到云端。
- **换模型，保留记忆。** 对话记录和长期记忆可以保存在本机。无论连接本地 Ollama，还是使用自己的 API 密钥调用远程模型，咕咕都能在同一工作空间里沿用你之前的命名习惯和交付偏好。
- **按需同步。** 在自己的服务器或 NAS 上部署 Web Host，即可跨设备同步项目、联系人、日历活动、普通笔记和画布。工作文件和附件本体留在原设备。对话与个人记忆共用一个独立的同步开关，默认关闭。

> 即使关闭同步，使用远程模型或外部工具时，服务商仍可能收到任务所需的对话、记忆片段或文件内容。详见[隐私政策](docs/legal/zh/privacy.md)。

## 快速开始

### 安装桌面端

1. 在[版本发布页](https://github.com/Coffeiz/gugu-workspace/releases)选择 2.0 版本。测试版带有 Pre-release 标记。
2. **macOS（Apple Silicon）** 打开 `.dmg`，将咕咕拖入「应用程序」。**Windows（x64）** 运行 `.exe` 安装程序。

> **当前桌面版尚无正式开发者签名。** 请仅在确认安装包来自本项目发布页，且系统只提示开发者或应用未知时继续。
>
> - **macOS** — 首次打开被拦截后，进入「系统设置 → 隐私与安全性」，找到咕咕，点击「仍要打开」并确认。
> - **Windows** — 若提示「Windows 已保护你的电脑」，点击「更多信息 → 仍要运行」。

3. 使用本地账号进入工作台，新建项目，打开项目目录并放入工作文件。桌面端使用 SQLite 在本机保存工作空间记录。

### 使用 Docker 或 NAS 自部署

一个容器内包含 Web Host、管理后台、PostgreSQL 和 Redis。已有部署请先[检查数据库兼容性并备份数据](docs/ops/deploy.md)，再更换容器。

- **Docker** — 按[快速部署指南](docs/quick-deploy.md)设置 `ADMIN_PASSWORD`、构建镜像并启动容器。示例默认只允许本机访问。
- **NAS** — x86-64 设备导入以 `linux-amd64.tar` 结尾的镜像包，ARM64 设备选择 `linux-arm64.tar`。映射 TCP 端口 `9595`，为 `/data` 和 `/config` 分别挂载可写目录，升级时同时保留。管理员账号设置见 [NAS 部署手册](docs/ops/deploy.md)。

等服务器的 `/health/ready` 返回 HTTP 200 后，访问 `/admin/login` 进入管理后台。日常使用时，打开服务器根地址即可进入工作台。

### 连接设备与 AI 模型

- **跨端同步** — 在桌面端登录窗口选择「自定义服务器」，填写服务器根地址，使用网页端的同一账号登录。在「隐私与同步」中开启自动同步，对话与记忆可单独设置。
- **使用 AI** — 配置自己的模型或使用服务器提供的模型。在 GuguChat 中选定项目工作区，咕咕就能在对应目录中处理文件。

## 文档导航

| 我想了解 | 推荐阅读 |
| --- | --- |
| 工作空间与命令行 | [产品概览](docs/product/overview.md) · [CLI](packages/cli/README.md) |
| 部署与升级 | [Docker 快速部署](docs/quick-deploy.md) · [NAS、备份与迁移](docs/ops/deploy.md) · [Shell 沙盒](apps/web-host/deploy/bubblewrap/README.md) |
| 扩展咕咕的能力 | [Agent 指南](docs/agent/00-INDEX.md) · [工具与技能](docs/agent/05-TOOLS-AND-SKILLS.md) · [消息渠道](docs/agent/08-CHANNELS.md) |
| 咕咕如何查找和记住信息 | [上下文](docs/agent/04-CONTEXT-ENGINEERING.md) · [知识检索](docs/agent/06-RAG-AND-KNOWLEDGE.md) · [记忆与反思](docs/agent/07-MEMORY-AND-REFLECTION.md) |
| 参与开发 | [架构总览](docs/architecture/monorepo.md) · [共享前端](docs/frontend/README.md) · [Core](packages/core/README.md) · [桌面端](apps/desktop/README.md) · [Web Host](apps/web-host/README.md) |

[完整文档目录](docs/OVERVIEW.md) · [更新日志](CHANGELOG.md) · [隐私政策](docs/legal/zh/privacy.md) · [用户协议](docs/legal/zh/terms.md) · [Apache 2.0](LICENSE)

## 参与贡献

**反馈问题或提出建议。** 先搜索[已有 Issue](https://github.com/Coffeiz/gugu-workspace/issues)。报告问题时，请写明版本、运行平台、复现步骤、预期结果和实际表现，分享截图与日志前请移除凭据和隐私数据。提出功能建议时，可以从你想完成的工作和遇到的困难说起。

**在本地运行。** Fork 仓库并克隆到本地，准备 Node.js 26.13 及以上的 26.x 版本和 pnpm 10.15.0。在支持的桌面平台上，从仓库根目录执行以下命令启动桌面端。

```sh
pnpm --filter './apps/desktop...' --filter './apps/ui' install --frozen-lockfile
node apps/desktop/node_modules/electron/install.js
pnpm --dir apps/desktop dev
```

开发服务端请参考 [Web Host 开发指南](apps/web-host/README.md)。桌面端与网页端共用 Vue 界面和 TypeScript Core，跨端功能优先在共享层实现，平台集成放在对应宿主中。

**提交 Pull Request。** 每次聚焦一个问题，同步更新相关文档，运行受影响包的[测试](docs/testing/README.md)和类型检查。用户可感知的改动请补充[中英文 Changeset](docs/ops/release.md)。按 [PR 模板](.github/PULL_REQUEST_TEMPLATE.md)说明改动目的、验证结果和未验证项。

## 联系方式与社区

<p align="center">
  <a href="https://www.gugugu.site">咕咕官网</a> ·
  <a href="mailto:coffeiz216@gmail.com">coffeiz216@gmail.com</a> ·
  <a href="https://coffeiz.space">个人主页</a>
</p>

<p align="center">
  <img src="docs/assets/QRCode/QQGroup.jpg" width="148" alt="使用 QQ 扫码加入咕咕交流群"><br>
  <strong>QQ 交流群</strong> · 699484238
</p>
