# Web Host

`@gugu/web-host` 是基于 Node.js 26 和 Fastify 的 Web 宿主，负责 HTTP/SSE、账号、管理后台、共享业务装配、后台任务和 IM 消费。静态资源来自 `apps/ui/dist`。Web 使用 PostgreSQL，部署时应配套独立 Redis。详细边界见[后端概览](../../docs/backend/OVERVIEW.md)。

Web、Admin 和 Desktop 共用仓库根 `package.json` 的产品版本。Web Host 可单独发布镜像。刷新页面后查看 DevTools 的 GUGU 横幅，或访问 `/version.json` 核对当前静态构建。详见[发布规范](../../docs/ops/release.md#3-版本号与-changelog)。

[首次部署](../../docs/quick-deploy.md) · [部署手册](../../docs/ops/deploy.md) · [数据库迁移](../../packages/database/README.md) · [测试](../../docs/testing/README.md)

配置 Redis 时，Admin 认证版本和登录限流在实例间共享；Redis 认证版本不可用时返回 503。未配置 Redis 时使用单进程内存版本和限流，Host 重启会使旧 Admin token 失效，因此该模式只适用于单实例。Admin 审计写入失败不阻断登录。业务 API 需要 PostgreSQL；数据库不可用时只开放 Admin 配置界面和连接测试。未配置 Redis 时，注册的 fail-closed 限流和验证码能力不可用。

### 桌面账号接入

在桌面登录弹层选择「自定义服务器」，填写部署方提供的 WebHost 根地址。登录前，桌面读取 `GET /api/v1/auth/capabilities`，据此显示注册入口、邮箱验证码及可用的同步功能。

| 接口 | 桌面请求与响应 |
| --- | --- |
| `GET /api/v1/auth/capabilities` | 无需登录，返回协议版本、`self-hosted` 类型、注册方式与同步能力 |
| `POST /api/v1/auth/registration-code` | 邮箱验证码模式提交 `email` |
| `POST /api/v1/auth/register` | 提交 `username`、`email`、`password`，验证码模式附带 `verificationCode`。桌面发送 `X-Auth-Transport: bearer`，成功返回公开账号资料 |
| `POST /api/v1/auth/login` | 提交 `username`（也可填邮箱）、`password`，请求头附带 `X-Auth-Transport: bearer` 和 `X-Device-ID`（UUID） |
| `GET /api/v1/auth/me` / `POST /api/v1/auth/logout` | 使用 Bearer 会话查询账号或撤销当前设备的会话 |

WebHost 在管理员启用注册邮箱验证且系统 SMTP 可用时声明 `email-code`。Redis 保存验证码摘要并处理冷却和尝试次数。账号创建成功后消费验证码。桌面注册成功后回到登录表单，以独立设备会话打开对应工作区。


## Worker 默认值

每个 Web Host 进程只执行一个 Web 或 IM 对话 Run，交互确认恢复共用同一个席位。任务排队时由持久队列保管，轮到执行时再认领租约。IM 入站消费和历史维护分别以并发 1 运行。HTTP 请求、SSE 连接及各自串行的定时任务、索引和清理 Worker 继续独立运行。

## 浏览器后台提醒

Web 和日历提醒仍会进入站内通知中心。要让关闭网页的用户也能收到通知，请通过 HTTPS 提供 Web 站点，应用数据库迁移，并为同一部署的所有实例配置同一组 VAPID 密钥。用 `corepack pnpm --filter ./apps/web-host exec web-push generate-vapid-keys` 生成一次密钥，然后通过部署的密钥管理配置：

- `GUGU_WEB_PUSH_PUBLIC_KEY` 和 `GUGU_WEB_PUSH_PRIVATE_KEY` 使用生成的公私钥。更换密钥后，浏览器需要重新订阅。
- `GUGU_WEB_PUSH_SUBJECT` 使用运维联系邮箱（`mailto:`）或 HTTPS 联系地址。

Web Host 需要能访问浏览器提供的公网推送服务。iOS 和 iPadOS 用户先将站点添加到主屏幕，再从主屏幕打开并启用推送。通知横幅只显示通用提示，正文需登录后在通知中心查看。浏览器或系统禁用通知时，可继续在站内查看提醒。

## Linux 沙盒

站内主会话由管理员设置和账号归属决定文件访问范围。会话工作区决定默认目录，未选择时使用 `/personal`。普通模式在持久写入前确认，自动模式仍校验目录归属。聊天无需额外授予长期权限。IM 和定时任务单独核验授权。

桌面与 WebUI 的授权职责和审批策略见 [Agent 权限与审批设计](../../docs/architecture/PERMISSIONS.md)。

Web 及 IM 的沙盒命令、交互终端和 MCP stdio 共用 [Bubblewrap 实现](../../packages/sandbox/README.md)。MCP stdio 仅挂载所属账号的默认工作区，始终断网。

一体化镜像内含独立 Debian 根，Web 服务、数据库、缓存和沙盒在同一容器运行。按[首次部署](../../docs/quick-deploy.md)检查资源限制和专用策略，启动后在管理后台核实沙盒状态。

原生 Linux 部署使用专用服务账号。管理员运行一次 [Bubblewrap 安装器](deploy/bubblewrap/README.md) 构建同一套工具环境。Web Host 自动检查只读运行根、目录授权和隔离能力。默认断网，用户终端策略为「自动」。

咕咕聊天和命令式终端执行单条 `rm` 时，使用现有危险命令权限和一次性确认，将授权路径移入磁盘回收站。支持字面量文件路径、`--` 与短选项 `-r`、`-R`、`-f`，回收项可恢复并沿用 30 天保留期。请用文件库回收站执行永久删除。

咕咕可用 `delete_file(path)` 按沙盒映射路径回收文件。工具成功后返回回收项路径。使用 `list_trash` 查看磁盘回收站，再将返回的 `/trash/<回收项 UUID>` 路径传给 `restore_file`、`restore_folder` 或 `permanent_delete(path)`。永久删除也支持 `paths`（最多 50 项）和 `all=true`（清空）。确认期间回收项变化时，需要重新确认。写操作均需逐次确认，删除和恢复受会话挂载权限约束。工作区文件按授权目录和相对路径解析。

脚本、解释器和无法识别为普通写入的组合命令使用只读挂载。可识别的普通写入（如 `mkdir`、`touch` 和工作目录内的重定向）仍可写入授权目录。交互式终端中的受管目录为只读。

系统 Shell 由 Web Host 管理，管理员与用户均开启后，模型可用 `scope=system` 申请以 Web Host 服务账号执行。普通模式首次确认后，同一会话在 30 分钟内可直接执行。自动模式与系统 Shell 同时开启时跳过逐条确认，管理员和用户的命令权限继续生效。临时授权保存在当前进程，重启后需要重新确认。

## Docker 一体化部署

默认 Agent 提示词由 `@gugu/core` 的 `resources/prompts/` 随包发布。Web 对话、定时任务和 IM 维护优先读取文件存储根目录下的 `.agent-prompts/`，只有缺少覆盖文件时才读取 Core 默认值。管理员保存时只写覆盖目录。首次升级时，如果旧部署的 `assets/agent-prompts/` 仍可访问，会导入与默认值不同的内容，已有覆盖优先。容器替换前，可将自定义旧模板复制到持久化的 `.agent-prompts/` 并保持原文件名和子目录。

运行配置默认位于 Web Host 包目录的 `config.override.json`，可用 `GUGU_CONFIG_OVERRIDE_FILE` 指定。镜像使用 /config/config.override.json。管理员保存需要部署预先提供合法的配置文件，首次配置可从空 JSON 对象开始。Web Host 默认追加写入包目录的 `logs/gugu.log`，部署可用 `GUGU_LOG_FILE` 指定固定路径。一体化镜像将日志放在持久卷的 `/data/logs/`。常规日志与同目录下仅供服务器运维查看的 `gugu-diag.log` 各按 10 MiB 轮转并保留最近 10 份归档。Debug 页可以分页和搜索常规归档。Agent Run 与 Desktop 共用 `@gugu/log` 的 JSONL 事件、字段白名单和诊断格式。Run 失败时，常规和诊断记录通过同一 Run 指纹关联。 Node Gateway 的常规事件写入 `gugu-gateway.log`，Sandbox 和宿主生命周期事件写入 `gugu.log`。同一运行故障的常规记录与私有诊断通过 `incident` 关联。迁移时可将旧日志复制到同目录，以 `gugu.log.history-<13 位毫秒时间戳>-<64 位十六进制唯一标识>` 命名，自动轮转会保留这些迁移归档。BYOK 优先使用显式主密钥或工作区外的 `CREDENTIALS_MASTER_KEY_FILE`。Linux Web Host 默认读取 `GUGU_DATA_DIR/.byok-master-key`，未配置数据目录时使用 `$XDG_STATE_HOME/gugu/.byok-master-key`，再默认到 `~/.local/state/gugu/.byok-master-key`。首次保存凭据时自动创建，迁移已有凭据时须把原主密钥放入默认路径或显式指定原文件。

按[部署手册](../../docs/ops/deploy.md)挂载 `/data` 和 `/config`。镜像内置 PostgreSQL 19 与 Redis，启动时自动迁移。

启用 IM 时仅在一个实例设置 `IM__RUNTIME_OWNER=node`，保留 PostgreSQL 消费归属锁。默认 `disabled` 不消费 IM。检查运行状态并用合成账号确认消息不重复，重启后验证文件和模型凭据仍可用。

## 本地运行

使用 Node 26.13 或更新的 26.x 与 pnpm 10.15.0。在安全环境中按 [.env.example](.env.example) 向进程提供 `SECRET_KEY`、`GUGU_WEBUI_DATABASE_URL`、`GUGU_WEBUI_REDIS_URL` 和独立存储目录。需要管理员登录时设置 `ADMIN_PASSWORD`。默认从 `/admin` 进入，可用 `ADMIN_SECURITY_PATH` 配置[自定义入口](../../docs/ops/deploy.md#后台安全入口)。优先使用专用开发数据库。首次准备在仓库根目录执行以下命令。

```sh
corepack pnpm install --filter '{./apps/web-host}...' --filter '{./apps/ui}...' --frozen-lockfile
corepack pnpm --filter ./apps/web-host build
corepack pnpm --filter ./apps/web-host migrate apply
corepack pnpm --filter ./apps/web-host migrate check
corepack pnpm --filter ./apps/web-host dev
```

另开终端运行 `corepack pnpm dev:web`。要验证生产静态资源，先 `corepack pnpm build:web`，再用 `corepack pnpm --filter ./apps/web-host start` 启动已编译的宿主。

### 服务端目录

- `src/main.ts` 处理进程启动和退出信号，`src/startup/server.ts` 负责服务启动、就绪检查与资源关闭顺序。
- `src/app.ts` 创建 Fastify 应用并注册公共 HTTP 能力。用户路由由 `src/http/routes.ts` 装配，附件、会话、文件和管理端分别在所属模块注册。
- `src/modules/agent/` 按职责组织。会话在 `sessions/`，消息和队列在 `chat/`，运行与恢复在 `run/`，交互在 `interactions/`。附件、LLM、上下文、记忆、检索和工具各有目录。
- `src/modules/auth/` 按会话、注册、账号管理和用量拆为 `session/`、`registration/`、`account/`、`quota/`。路由和存储实现随业务归位。
- `src/startup/` 组合进程级依赖，包括登录、Agent 运行时、Mind 服务和后台任务。共享业务规则位于 Core。

### 开发监听

日常开发执行 `corepack pnpm --filter ./apps/web-host dev`。该命令监听 Web Host 源码，以及 Core、Database、FS、Sandbox 的增量编译产物，并在变化后重启 Host；重启会中断正在执行的请求。首次缺少依赖制品时按命令提示初始化。启动时沿用进程已有环境变量，运行配置由开发者通过既有安全方式提供，不会改写配置文件。

共享包编译失败时先修复错误，旧制品不代表新代码；内置技能 Markdown 资源修改后需运行 Core 的资源构建脚本。部署和生产验收仍使用完整构建。

### Node Web Host 数据库迁移

使用 PostgreSQL 15 或更新版本。构建 Web Host 后，将 `GUGU_WEBUI_DATABASE_URL` 指向新数据库或新 schema。启动 Host 时使用同一个目标库和 schema。

```sh
corepack pnpm --filter ./apps/web-host migrate apply
corepack pnpm --filter ./apps/web-host migrate check
```

`check` 只读，待迁移时输出 `pending` 并退出 2。`apply` 按编号在同一事务执行，重复执行返回 `unchanged`。缺少登记的业务表、迁移记录异常或结构漂移会报错。已有开发库需要保留时，给 2.0 使用新的数据库或 schema。完整目录和扩展约定见 [数据库迁移](../../packages/database/README.md)。

## 回归测试

快速检查用 `corepack pnpm --filter ./apps/web-host test:fast`。包含 PostgreSQL、Redis、FFmpeg 和主进程的完整集成测试需要隔离环境，具体变量与运行条件见 [测试手册](../../docs/testing/README.md)。禁止复用用户数据库、运行配置或业务 Redis。
