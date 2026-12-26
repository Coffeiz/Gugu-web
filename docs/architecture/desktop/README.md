# 咕咕桌面端架构

[系统架构](../README.md) · [桌面开发与构建](../../../apps/desktop/README.md)

| 文档 | 范围 |
| --- | --- |
| [Agent 权限与审批设计](../PERMISSIONS.md) | 共享审批策略与两个宿主的授权职责 |
| [网络方案](NETWORK.md) | 系统代理、Core 和宿主出站、沙箱边界 |
| [Shell 执行权限](../PERMISSIONS.md#宿主机-shell) | 宿主执行、临时会话授权与完全访问 |
| [数据架构](DATA.md) | SQLite、用户文件、工作区和本地执行 |
| [视觉与层级规范](../../frontend/DESKTOP-UI.md) | Electron 窗口、Shell 和共享界面组件 |
| [账号与官方云](../ACCOUNTS.md) | 登录、资料、同步与官方云模型额度 |

## 启动、登录与切换

渲染进程通过 [Desktop 契约](../../../packages/desktop-contracts/)调用主进程。主进程选择账号、打开本机 Core 并管理系统权限。登录 Web Host 后，桌面切换到该服务器账号在本机的工作区；退出后返回本地账号。文件授权、数据库和同步游标随工作区隔离。详见[工作区与数据](DATA.md)。

## Agent 时间与时区

桌面 Agent 的系统提示、时间工具和日期上下文以运行机器的系统时区为准，每次运行从桌面主机环境读取；用户资料中的时区偏好和续接快照不会覆盖它。Web Host 的 Agent 按用户设置的时区运行。这是两种 Host 的明确适配差异，共享时间工具只消费 Host 提供的可信时区。

## Agent 运行与能力边界

[共享运行时](../../agent/02-ARCHITECTURE.md)负责会话、工具契约、记忆规则与搜索。本机 [Runner](../../../apps/desktop/src/main/modules/agent/run/runner.ts)装配 SQLite、本机文件和模型端口。记忆正文位于当前账号的数据目录，SQLite 保存会话、运行和检索索引。模型调用可能引用相关记忆，见[数据处理](../../security/data-handling.md)。

会话可以绑定工作区。每次运行开始时按当前账号重新核验目录。拖入文件提供的是受授权的文件引用，不代表对整个父目录授权。工作区选择、单个附件访问和[宿主 Shell 执行](../PERMISSIONS.md#宿主机-shell)分别校验。工具失败时先检查当前工作区与执行范围，再检查确认回执。

## Agent 邮件

桌面 Agent 复用 Core 的 `send_email` Schema、确认编排和持久投递回执；桌面 Host 通过 Main 进程适配现有邮件账户与 SMTP 发送器。密码由 Electron 主进程用[本机凭据密钥](../desktop-credentials.md)加密，Core/Worker 只获得脱敏账户信息及本进程内的账户版本标识，发送请求回到 Main 进程执行。确认快照绑定当前发件账户版本、收件人及邮件内容；账户或目标变化时要求重新发起确认。持久发送尝试在访问 SMTP 前认领，结果未知时不自动重发。

当前桌面工具仅在可交互的私聊 Agent Run 中注册，复用 Core 的纯文本、咕咕模板和 HTML 邮件契约。附件只接受当前消息中已授权的本机文件引用，不上传文件或接受模型提供的任意路径；最多 5 个，每个不超过 10 MiB、合计不超过 25 MiB。自定义 HTML 由共享净化器处理，发件前确认绑定账户版本、收件人、邮件内容及附件摘要。发件账户取桌面邮件设置中的首个已连接账户，群聊不注册发信工具。Shell 权限仍由桌面 Host 独立负责，见 [Shell 执行权限](../PERMISSIONS.md#宿主机-shell)。

## 历史设计

[迁移方案](../_archive/桌面应用迁移方案.md)与[早期职责划分](../_archive/Gugu-Core与桌面端职责划分方案.md)只用于追溯设计。

## 账号与运行资源

[账号生命周期](../../../apps/desktop/src/main/startup/lifecycle.ts)管理本机 Core 连接。[运行模块入口](../../../apps/desktop/src/main/startup/agent.ts)单独打包到 `host/agent/runtime.mjs`，由 Sidecar 加载，不能导入 Electron。运行模块与宿主 RPC 通过同一组 Core 公开入口解析契约。

账号级 Runner 持有[检索和向量预热](../../../apps/desktop/src/main/modules/agent/rag/account.ts)、[会话投递](../../../apps/desktop/src/main/modules/agent/sessions/delivery-worker.ts)和[历史维护](../../../apps/desktop/src/main/workers/agent-retention.ts)。单次运行创建自己的模型、工具与授权上下文。关闭时停止唤醒，取消预热和定时器，等待在途任务释放。重复关闭共享同一个结果。构建后运行 `smoke:sidecar`，用隔离副本验证启动和重启。
