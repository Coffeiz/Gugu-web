# 后端总览

[工作区架构](../architecture/README.md) · [本地启动和配置](../../apps/web-host/README.md) · [存储结构](storage.md) · [部署](../ops/deploy.md)

## 运行方式

同一套领域代码支持两种宿主。Web 请求带认证会话，经 Fastify 进入按用户隔离的服务。桌面请求经 Electron 主进程校验，交给本机 Core 或受信系统接口处理。Web 需要 PostgreSQL 和 Redis。桌面使用 SQLite 和本机文件目录，本地账号可独立运行。

```mermaid
flowchart TD
  W[Web 主站和 Admin] -->|HTTP / SSE| H[Web Host]
  D[Desktop Renderer] -->|具名 IPC| M[Electron 主进程]
  M -->|私有 NDJSON| P[本机 Core 进程]
  H --> C[共享领域包和 Agent Runtime]
  P --> C
  H --> PG[(PostgreSQL)]
  H --> R[(Redis)]
  P --> SQ[(SQLite)]
  H --> G[IM 协议和消息适配]
  M --> G
```

## 请求与模块

以下路径相对于 [apps/web-host/src](../../apps/web-host/src/)。

| 入口 | 责任 |
| --- | --- |
| `main.ts`、`startup/server.ts` | 启动服务、就绪探测、进程信号和有序关闭 |
| `app.ts`、`http/routes.ts` | 组装 Fastify、注册公共和受保护的 HTTP 能力。主站和后台走各自的入口 |
| `modules/auth/`、`modules/admin/`、`modules/security-events/` | 账号、会话、管理权限与安全事件 |
| `modules/projects/`、`calendar/`、`mind/`、`search/` | 项目、日历、笔记、画布和搜索。业务校验优先调用共享包 |
| `modules/files/`、`workspaces/`、`undo/` | 授权目录、读写和预览、回收站与可撤销操作 |
| `modules/agent/`、`skills/`、`mcp/`、`byok/` | 对话运行、工具、技能、连接器和自定义模型凭据 |
| `modules/im/`、`scheduled-tasks/`、`live/`、`notifications/` | 消息接入、任务触发、实时通知和投递 |
| `modules/sync/`、`data-portability/` | 已支持对象的设备同步与显式数据导入导出 |

Web UI 在 `apps/ui/src/web/` 接入 HTTP、SSE 与鉴权，Desktop 在 `apps/ui/src/desktop/` 接入 preload。共享 UI 只使用宿主对外提供的能力。新增功能同时核对 UI、Agent、IM 与适用的命令行入口。各模块自己的路由注册与请求校验定义有效 API，客户端使用共享契约和类型。

## 可信身份与数据

1. 登录和会话校验由 `@gugu/auth` 等包支持。服务端从已验证会话取得 owner，Desktop 从当前账号和设备上下文取得 owner。请求里的用户标识不能代替授权。
2. 领域仓储在事务中约束 owner、对象和版本。`@gugu/database` 提供驱动、表类型和迁移，`@gugu/core` 等领域包管理业务用例。各端分别执行[数据库迁移](../../packages/database/README.md)。
3. 文件内容由授权文件系统提供。聊天附件、工作区文件、技能和记忆有不同生命周期，详见[存储说明](storage.md)。
4. 数据库保存可恢复事实。Redis 用于 Web 的协调、租约、缓存与事件传递。写入超时要先核对持久记录、状态或收据，禁止猜测写入失败并直接重放。

## 聊天、任务与消息

- [共享运行时](../../packages/core/src/agent/README.md)定义上下文、模型协议、工具调用、交互与取消。Web 在 `modules/agent/run/` 装配调度、检查点、事件和恢复，Desktop 在 `apps/desktop/src/main/modules/agent/` 对接本机运行环境。
- IM 的协议适配放在 `packages/gateway/`，Web 的生产接线在 `modules/im/gateway/`。只在一个消费实例启用 `IM__RUNTIME_OWNER=node`，并保留数据库归属锁。禁用时不启动消费。
- 定时任务由调度、领取、执行和投递组成。领取者须持续持有租约，发送前再次校验任务状态。群聊、私聊、普通成员和主人各有独立的身份校验。工具发现和实际调用都要核对权限。
- 需要调用 Shell 时区分 Web 隔离执行与桌面设备授权。安装器按宿主能力叠加沙盒配置，默认断网，必须单独检查就绪状态，容器与原生 Linux 的要求见 [Bubblewrap 说明](../../apps/web-host/deploy/bubblewrap/README.md)。

## 启动与排障

在仓库根使用 Node.js 26.13+ 的 26.x 和 pnpm 12.30.1。开发前按 [Web Host 说明](../../apps/web-host/README.md) 提供专用服务连接、持久化目录和运行配置。首次编译后使用 `corepack pnpm --filter ./apps/web-host dev` 监听，另起 `corepack pnpm dev:web`。共享包变更可能触发宿主重启。

- 进程无法启动时，检查连接、迁移状态和目录权限。应用启动前先对目标库执行 `migrate check`，有待迁移时备份后执行 `migrate apply` 再检查。
- `/health` 检查服务存活，`/health/ready` 检查就绪。静态入口、登录和业务 API 还需独立验收。
- 普通日志使用 `@gugu/log` 的允许字段和指纹。涉及私有上下文时只在授权范围内查看受限诊断。不要记录凭据、用户输入、文件名或模型正文。
- 变更后的验证按[测试手册](../testing/README.md)执行，涉及部署时再检查[镜像、持久化与恢复](../ops/deploy.md)。

## 从故障现象定位入口

| 现象 | 先检查 | 后续核对 |
| --- | --- | --- |
| 页面能打开，但业务不可用 | [就绪检查与数据库迁移](../ops/deploy.md) | 区分静态页面、账号认证和数据库连接 |
| 桌面已登录，网页没有记录 | 当前账号、数据是否仍在本地工作区 | [同步开关、队列与游标](../../packages/sync/README.md) |
| 看得到工具，操作被拒绝 | 场景身份、资源归属和[审批](../architecture/PERMISSIONS.md) | 宿主端口、沙盒就绪和运行租约 |
| 本机聊天记录已更新，IM 未收到 | [渠道出站](../agent/08-CHANNELS.md) | 分开核对工具回执、目标 Run 和平台确认 |
