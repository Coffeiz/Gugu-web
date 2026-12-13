# Gugu 2.0 Monorepo 架构

本文描述当前 Node.js 工作区。跨端能力从共享业务契约、组件和验证规则开始，宿主分别提供网络、数据库、系统权限和设备接口。

## 目录与职责

| 目录 | 职责 |
| --- | --- |
| `apps/ui/` | Vue 工作台、Web 管理后台与 Desktop renderer。共享展示逻辑，通过各端适配器调用服务 |
| `apps/web-host/` | Fastify HTTP/SSE、可信身份、账号用例、PostgreSQL 与后台任务装配 |
| `apps/desktop/` | Electron 窗口、preload、IPC、Core Host 启停、原生文件和安全凭据适配 |
| `packages/core/` | 项目、文件、笔记、日程、会话等业务用例，以及 Agent Runtime |
| `packages/auth/` | 登录、会话状态校验和撤销流程，远程登录客户端与协议契约 |
| `packages/users/` | 资料字段校验与归一化，资料和头像服务契约 |
| `packages/database/` | Kysely 装配、共享表类型、引擎原语和迁移 |
| `packages/gateway/` | IM 协议适配、消息归一化及两端可复用的收发逻辑 |
| `packages/desktop-contracts/` | Desktop 窗口与能力桥接契约 |
| `packages/fs/`、`packages/sandbox/` | 文件系统操作与沙箱执行基础能力 |
| `packages/charts/`、`packages/log/` | 图表渲染与结构化日志 |
| `packages/loopscope/`、`loopscope/` | Trace 接入与独立 Collector、存储和查看工具 |
| `packages/sync/`、`packages/scheduler/`、`packages/email/`、`packages/search/` | 同步契约与规则、任务调度、邮件处理和检索 |
| `packages/cli/`、`packages/acp/` | 命令行入口与 Agent Client Protocol 适配 |
| `Dockerfile`、`docker-compose.yml`、`apps/web-host/deploy/`、`scripts/` | Web Host 构建、部署与维护 |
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

新增跨包调用使用 `package.json#exports` 中的公开入口。Core 的内部重构应优先收敛宿主调用面，再清理现有 `#core-source/*` 深引用。UI 可导入面向客户端的 DTO、客户端和展示工具。数据库连接、凭据和本机路径解析通过相应 Host 持有的端口提供。

## 账号与业务归属

Auth 负责凭据验证、登录和会话撤销。Users 负责显示名、头像引用、时区等资料。Web Host 协调注册、停用和注销，Desktop 主进程管理远程账号会话与本机凭据。改密、找回密码及登录标识变更归认证流程。Core 使用可信 `ownerId` 限定资源归属，Web 从认证会话确定 owner，Desktop 由本地宿主确定。

当前已接入 `@gugu/auth` 的登录、会话校验和撤销，Desktop 已接入远程客户端。Users 已接入资料字段处理。独立改密 API 已接入设置页，资料读取、更新和头像上传已接入 Users 路由，其余账号用例仍在迁移中。详见 [账号架构与 API](account-api.md)。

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
