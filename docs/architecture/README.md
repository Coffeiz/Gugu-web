# 咕咕 2.0 系统架构

咕咕把项目、文件、笔记、日程与 Agent 放在同一个工作区。桌面端可独立运行，浏览器通过 Web Host 工作。两个宿主复用业务代码，各自管理身份、存储和系统权限。

[文档导航](../OVERVIEW.md) · [桌面端](desktop/README.md) · [后端服务](../backend/OVERVIEW.md) · [账号](ACCOUNTS.md) · [权限](PERMISSIONS.md) · [Agent](../agent/02-ARCHITECTURE.md)

## 一次操作在哪里执行

```mermaid
flowchart TB
  U[用户操作项目或发送消息] --> UI[共享 Vue 工作台]
  M[用户发送 IM 消息] --> GW[Gateway 解析消息与身份]
  UI -->|IPC| D[Electron 主进程]
  UI -->|HTTP| W[Fastify Web Host]
  GW --> H[接入该渠道的宿主]
  D --> C[宿主内的 Core 实例]
  W --> C
  H --> C
  C --> A[Agent 运行时]
  A -->|已授权工具| B[项目、文件与笔记用例]
  C -->|直接操作| B
  B --> P[当前宿主的存储端口]
```

用户在界面修改项目时直接调用业务用例。让 Agent 整理项目时，运行时先选择上下文和模型，按[工具权限](PERMISSIONS.md)调用同一组业务能力。任务可委派给[子 Agent](../agent/13-SUBAGENT.md)。MCP 和技能的接入方式见[工具与技能](../agent/05-TOOLS-AND-SKILLS.md)。

## 部署与存储

```mermaid
flowchart TB
  U[用户打开工作区] --> D[桌面应用]
  U --> B[浏览器]
  D --> L[本机 SQLite 与文件目录]
  D -->|可选登录与同步| W[自部署 Web Host]
  D -->|可选登录| S[官方云服务]
  B --> W
  W --> P[服务端 PostgreSQL 与持久化目录]
```

桌面登录服务器后仍在[本机工作区](desktop/DATA.md)执行本地操作。同步服务按账号和授权交换变更，渲染进程不直连服务器数据库。自部署的一体化镜像与持久化配置见 [Web Host](../../apps/web-host/README.md)。

## 数据如何流动

```mermaid
flowchart TB
  U[用户在桌面编辑项目] --> A[核验账号与项目归属]
  A --> L[保存本机变更]
  L --> UI[本机界面显示结果]
  L --> Q{该资源已启用同步吗}
  Q -->|否| Local[保留在本机]
  Q -->|是| S[同步队列]
  S -->|连接可用| R[服务器校验身份和变更]
  R -->|接受| C[记录同步进度]
  R -->|冲突| F[按资源规则处理冲突]
```

这里以项目记录为例。文件内容、会话和记忆有独立的同步范围，不能只凭设备在线推断已完成同步。模型调用和外部工具还可能单独传输任务所需内容，见[数据处理边界](../security/data-handling.md)。

## 修改前先查哪里

| 变更 | 先检查 | 回归边界 |
| --- | --- | --- |
| 项目、文件或笔记 | Core 用例和宿主的存储端口 | Web 与桌面的归属、撤销、跨账号隔离 |
| 模型、工具或 IM | [工具注册](../agent/05-TOOLS-AND-SKILLS.md)与 [Gateway](../../packages/gateway/README.md) | 普通会话、IM 主人、普通成员分别能发现和实际执行什么 |
| 登录与同步 | [账户 API](ACCOUNTS.md)、[同步协议](../../packages/sync/README.md) | 离线写入、重连重放、切换账号与权限撤销 |
| 安装与更新 | [发布流程](../ops/release.md)、[更新器](../../packages/updater/README.md) | 桌面附件与多架构容器索引分别校验 |

## 目录与职责

| 目录 | 职责 |
| --- | --- |
| [`apps/ui/`](../../apps/ui/README.md) | Vue 工作台、Web 管理后台与 Desktop renderer。共享展示逻辑，通过各端适配器调用服务 |
| `apps/web-host/` | Fastify HTTP/SSE、可信身份、账号用例、PostgreSQL 与后台任务装配 |
| `apps/desktop/` | Electron 窗口、preload、IPC、Core Host 启停、原生文件和安全凭据适配 |
| `packages/core/` | 项目、文件、笔记、日程、会话等业务用例，以及 Agent Runtime |
| `packages/auth/` | 登录、会话状态校验和撤销流程，远程登录客户端与协议契约 |
| `packages/users/` | 资料字段校验与归一化，资料和头像服务契约 |
| `packages/database/` | Kysely 装配、共享表类型、引擎原语和迁移 |
| `packages/gateway/` | IM 协议适配、消息归一化及两端可复用的收发逻辑 |
| `packages/desktop-contracts/` | Desktop 窗口与能力桥接契约 |
| [`packages/fs/`](../../packages/fs/README.md)、`packages/sandbox/` | 文件系统操作与沙箱执行基础能力 |
| [`packages/charts/`](../../packages/charts/README.md)、[`packages/log/`](../../packages/log/README.md) | 图表渲染与结构化日志 |
| [`packages/loopscope/`](../../packages/loopscope/README.md)、`loopscope/` | Trace 接入与独立 Collector、存储和查看工具 |
| `packages/sync/`、`packages/scheduler/`、`packages/email/`、`packages/search/` | 同步契约与规则、任务调度、邮件处理和检索 |
| `packages/cli/`、[`packages/agent-adapter/`](../../packages/agent-adapter/README.md) | 桌面命令行客户端与外部 Agent 适配层 |
| [`packages/updater/`](../../packages/updater/README.md) | 版本发现、渠道与平台选择、发布清单和制品校验 |
| `Dockerfile`、`compose.yaml`、`apps/web-host/deploy/`、`scripts/` | Web Host 构建、部署与维护 |
| `agentskills/`、`docs/` | 工程约定、设计和运行说明 |

## 共享包源码与构建

共享包在 `src/` 中使用严格 TypeScript。日志、LoopScope 桥接和图表（包括渲染 Worker）由 TypeScript 同时生成 ESM 和类型声明，包入口从 `dist/` 加载。前端开发时 Vite 直接监听图表源码。Core 构建在宿主编译前准备这三个依赖，单独运行图表或桥接测试时使用对应包的 `pnpm test`，由测试命令先构建。

仓库测试、开发、发布脚本与 Unicode 16 生成器统一使用 TypeScript。Node 26 直接运行可擦除语法的脚本，Core 测试使用 Vitest。运行 `corepack pnpm check:shared-ts` 检查源码、共享包入口与例外清单。共享包构建后执行 `corepack pnpm typecheck:scripts`、Desktop 和 UI 类型检查。质量报告见 [维护指南](../../scripts/quality/README.md)。

## 调用方式与依赖方向

```mermaid
flowchart LR
  W["Web UI"] -->|HTTP / SSE| WH["Web Host"]
  D["Desktop UI"] -->|Electron IPC| E["Electron 主进程"]
  E <-->|Core Host 协议| DH["Desktop Core Host"]
  WH --> C["Core 业务 API"]
  DH --> C
  WH --> A["Auth / Users"]
  WH --> G["IM Gateway"]
  E --> G
  C --> S["持久化端口"]
  G --> S
  S --> PG[("Web · PostgreSQL")]
  S --> SQ[("Desktop · SQLite")]
```

同进程调用包的公开入口，跨进程使用明确的 HTTP、SSE 或 IPC 契约。Host 负责协议转换、身份来源、进程生命周期和端口装配。相同业务动作从 HTTP、IPC 或 Agent 工具发起时，应汇到同一个用例，使用相同的权限和状态转换规则。

新增跨包调用使用 `package.json#exports` 中的公开入口。两端只从公开入口导入 Core。宿主专用能力采用逐项声明的领域子路径，禁止直接导入内部源码和构建目录。UI 可导入面向客户端的 DTO、客户端和展示工具。数据库连接、凭据和本机路径解析通过相应 Host 持有的端口提供。

## 账号与业务归属

Auth 负责凭据验证、登录和会话撤销。Users 负责显示名、头像引用、时区等资料。Web Host 协调注册、停用和注销，Desktop 主进程管理远程账号会话与本机凭据。改密、找回密码及登录标识变更归认证流程。Core 使用可信 `ownerId` 限定资源归属，Web 从认证会话确定 owner，Desktop 由本地宿主确定。

当前已接入 `@gugu/auth` 的登录、会话校验和撤销，Desktop 已接入远程客户端。Users 已接入资料字段处理。独立改密 API 已接入设置页，资料读取、更新和头像上传已接入 Users 路由，其余账号用例仍在迁移中。详见 [账号架构与 API](ACCOUNTS.md)。

## Agent、IM 与数据库

- **Agent Runtime** 管理上下文默认组装、工具执行、Run 生命周期、checkpoint 和恢复。IM、问候、定时、反思等场景只组装各自需要的差异。见 [Agent 目录约定](../../packages/core/src/agent/README.md) 和 [场景约定](../../packages/core/src/agent/scenes/README.md)。
- **IM Gateway** 管理平台连接与消息交付。Core 决定消息是否进入 Agent、绑定哪个会话和允许哪些工具。目标是 Web 与 Desktop 共用消息 API 和去重、领取、回执语义，现有宿主仍各有部分持久化和投递接线。
- **Database** 当前提供表类型、引擎迁移、SQLite 驱动和部分事务原语。两端使用 Database 工厂装配 Kysely。IM 收件仓储分别位于 Web Host IM Gateway 与 Core IM 模块。

### 数据库与迁移

```mermaid
flowchart TB
  W["Web Host"] -->|"注入 PostgreSQL 实例与可信身份"| L["Core · Gateway · Auth · Users"]
  D["Desktop Host"] -->|"注入 SQLite 实例与可信身份"| L
  L --> R["领域仓储<br/>权限、幂等、Run 与投递状态、事务边界"]
  R -->|"Kysely 类型化读写与事务"| B["@gugu/database<br/>实例装配、表类型、引擎原语"]
  B --> PG[("PostgreSQL")]
  B --> SQ[("SQLite")]
  M["共同逻辑迁移清单<br/>共享迁移主体与引擎专用步骤"] --> PG
  M --> SQ
```

Database 管理物理表和数据库约束。领域定义 IR、字段语义和业务事务。例如 Core 在一次事务内保存消息和登记 Run，Gateway 定义 IM 收件与确认，Auth 和 Users 保留各自的领域仓储。普通查询直接使用 Kysely。跨引擎差异通过薄适配处理，例如 PostgreSQL 行锁与 SQLite 写事务。

两端独立升级各自数据库。每项跨端变更共用一个编号、一份契约和验收条件，在清单中按引擎指定步骤。已有编号和校验记录保留。见 [Database 包](../../packages/database/README.md)。

## 模型调用与可观测性

Desktop 与 Web Host 共用 Core Provider Runtime。现有运行时负责上下文渲染、协议适配、工具事件和流解析，宿主注入模型绑定与传输。

托管模型由宿主按账号与服务配置选择。自定义模型使用授权的凭据和传输端口。`packages/gateway` 负责 IM 消息收发。远程推理服务与计费系统独立部署，本仓库的 Web Host 启动流程不管理它们。

LoopScope 独立采集和查看 Run trace。开发 trace 与普通运行日志采用不同的数据保留边界，生产日志不记录 Prompt、聊天正文或凭据。见 [LoopScope 观测约定](../../agentskills/loopscope/SKILL.md)。

## 开发与验收

- Workspace 成员和依赖以 [pnpm-workspace.yaml](../../pnpm-workspace.yaml) 与锁文件为准。各 Host 按其开发入口构建和监听共享包。
- 新增模块先明确数据所有者、公开入口、调用方向和事务边界。协议改动同步检查 Web、Desktop 和测试消费者。
- 对共享行为优先使用同一组契约测试，并在宿主入口覆盖权限、错误映射和数据迁移。两种数据库的并发语义需分别验收。
- 按 [仓库开发约定](../../AGENTS.md) 选择领域技能、测试和发布流程。

## 双宿主模块边界

从 Web 的 `apps/web-host/src` 或桌面的 `apps/desktop/src/main` 进入。先按职责选择目录，再找领域。对应实现见[运行调用图](../agent/02-ARCHITECTURE.md)与[桌面进程边界](desktop/README.md)。

| 目录 | Web Host | Desktop |
| --- | --- | --- |
| `modules/` | HTTP、租约及 PostgreSQL 适配 | 本机业务与 SQLite 适配 |
| `startup/` | 认证、应用、Agent 与后台任务装配 | 账号生命周期与独立 Agent 模块 |
| `adapters/` | 服务端网络、缓存和存储 | IPC 和本机网络 |
| `workers/` | 后台任务调度、重启与逆序关闭 | 账号级维护定时器和停止信号 |
| `platform/` | 无对应模块 | 窗口、菜单与更新器 |

共有领域使用同名目录，如 `workspaces`、`terminals`、`scheduled-tasks`。公共规则优先进入 Core，平台能力通过端口注入。新增领域须在[边界检查](../../scripts/tests/host-boundaries.ts)登记。双端日志对照测试只允许加载指定的两个 Web 诊断适配器。

## 待实施的模块化设计

[ARCH-8 · 功能包与页面扩展](../prds/PRD-ARCH-8-功能模块化与页面扩展架构.md) 定义一次选入、分端构建的装配方式。[AGENT-11 · 桌面智能体](../prds/PRD-AGENT-11-Agent解耦与桌面智能体接入.md) 是首个试点，计划将现有适配包迁为 `@gugu/external-agents`。
