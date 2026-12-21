# @gugu/database

Database 负责类型化表访问的基础设施。职责包括 Kysely 实例装配、表类型、驱动、事务和引擎差异，以及结构迁移和校验。领域负责自己的 IR、仓储、权限和业务事务。普通读写使用 Kysely。

## 现有入口

| 入口 | 当前用途 |
| --- | --- |
| `@gugu/database/schema` | 共享 Kysely 表类型和结构定义 |
| `@gugu/database/postgres/kysely` | 装配 PostgreSQL 实例或接入已有池适配器 |
| `@gugu/database/sqlite/kysely` | 从原生句柄装配 SQLite 实例，写事务使用 `BEGIN IMMEDIATE` |
| `@gugu/database/postgres` | PostgreSQL 迁移 |
| `@gugu/database/postgres/sync-triggers` | Web Host 同步触发器的定义和安装状态 |
| `@gugu/database/postgres/transaction` | 通用 PostgreSQL 事务执行器 |
| `@gugu/database/sqlite` | SQLite 初始化和迁移 |
| `@gugu/database/sqlite/driver`、`@gugu/database/sqlite/validate` | SQLite 驱动、配置和结构验证 |
| `@gugu/database/command`、`@gugu/database/error`、`@gugu/database/version` | 迁移命令和结果、基础错误、SQLite 与侧车共用结构版本 |

两端通过 Database 工厂装配 `Kysely<Database>`。Web Host 注入 PostgreSQL 实例，Desktop 的 Core Host 校验并升级 SQLite 文件后接入工厂，再将实例交给 Core 业务运行时。

- Web Core 的 PostgreSQL 连接池在首次查询时创建，运行时关闭时由 Kysely 销毁。Web Host 的其他池由宿主关闭。
- 借用 PostgreSQL 事务时，外层调用方管理提交、回滚和连接释放。借用适配器只关闭自身 Kysely 实例。
- Desktop 关闭运行时时先销毁 Kysely，再清理尚未被驱动关闭的原生句柄。文件校验或升级失败时由打开文件的一方关闭句柄。

## 领域仓储

IM 收件、去重、领取和投递恢复由 IM 领域处理。Web 的 PostgreSQL 仓储和 Telegram 游标事务位于 Web Host 的 IM Gateway 模块。Desktop 的 SQLite 仓储位于 Core 的 IM 模块，与附件登记、会话绑定及 Run 恢复在同一领域流程内协作。Database 提供这些流程使用的表结构、Kysely 实例和事务原语。

## 数据库迁移

| 路径 | 用途 |
| --- | --- |
| `src/shared/` | 统一的 `check` / `apply` 命令和退出语义 |
| `src/migrations/baseline/` | PostgreSQL 和 SQLite 当前基线 |
| `src/migrations/catalog.ts` | 双端共用的增量迁移清单 |
| `src/postgres/`、`src/sqlite/` | 引擎执行器、驱动与结构校验 |

新库先安装 `0000_baseline`，再执行该引擎适用的清单项目。现有开发库如果使用压平前的台账，会收到不兼容错误，迁移命令会保留原结构和数据。要启用新基线，请使用新的 PostgreSQL schema 或新的 SQLite 文件。

```sh
# Web Host，先构建并在进程环境中提供 GUGU_WEBUI_DATABASE_URL
pnpm --filter ./apps/web-host migrate apply
pnpm --filter ./apps/web-host migrate check

# Desktop，先构建 Core 后指定本地文件
pnpm --filter @gugu/core migrate apply --database "<数据库文件>"
pnpm --filter @gugu/core migrate check --database "<数据库文件>"
```

- `check` 只读取迁移状态和结构。待执行时输出 `pending` 并退出 2，状态完整时输出 `applied`。
- `apply` 成功后输出 `applied`。已应用且检查通过时输出 `unchanged`。遇到结构冲突或版本不兼容时以非零状态退出。
- PostgreSQL 在目标 schema 使用事务级锁和 `gugu_schema_migrations` 记录顺序、SQL 校验和与结构指纹。所有待执行步骤在同一事务提交。
- 使用 `public` 时，Web Host 首次启动会安装项目、工作区和通知同步。安装和复查共用[触发器定义](src/postgres/sync-triggers.ts)。复查按 `gugu_sync` 的安装状态逐组核对触发器，仅将定义完全匹配且正常启用的条目从基线指纹中分离。无关触发器仍参与校验。该规则不重写已记录的基线或迁移编号。
- SQLite 新库通过临时文件初始化后原子发布。覆盖安装或应用内更新后的首次启动会检查原数据库及迁移台账。待迁移时，在原库旁生成带时间戳的 `*.before-upgrade-*.bak` 快照，再事务性升级并校验。macOS 独占启动会先完成 WAL 检查点，再尝试同卷写时复制克隆；其他情况使用 SQLite 一致快照。备份仅包含数据库。本地文件库和附件文件无需备份。备份失败会阻止升级，升级或校验失败会回滚。手动执行 `migrate apply` 走同一升级流程。
- 每个数据库最多保留一份临时升级快照。新快照写入成功后清理旧快照；升级通过校验并提交后清理临时快照；升级失败则回滚事务并保留快照。清理失败会在后续启动重试。同目录的手动备份和其他库的备份由用户管理。
- 新增迁移统一登记在 `src/migrations/catalog.ts`，每项指定稳定编号、目标引擎和受管理对象。
- 同一项跨端变更在清单中只占一个编号和一项定义，`targets` 同时包含 `sqlite` 和 `postgres`。两端共享迁移契约和验收条件，包括要保留的数据、迁移后的业务约束和校验结果。
- SQLite 与 PostgreSQL 在同一定义内各自执行适合该引擎的 SQL 和事务步骤。跨端验收对两种引擎运行同一组业务校验，覆盖旧数据升级及新库初始化。涉及外部文件时，切换数据库引用前验证新路径中的文件可读且内容完整。
- 已执行的迁移编号保留，后续修正通过新的编号追加。此前已执行的桌面附件目录切换 `0074_desktop_chat_attachment_directory` 和 WebHost 附件路径变更 `0075_web_chat_attachment_cleanup` 沿用原编号。
- `build` 返回 Kysely 可编译语句，执行器在数据库事务内运行 SQL 和参数。共有步骤写一次，引擎差异放在该项的 `after.postgres` 或 `after.sqlite`。已登记的脚本及目标引擎清单保持稳定。
- PostgreSQL 共用原有迁移账本和锁。SQLite 在基线初始化或验证后执行逻辑迁移，用 `BEGIN IMMEDIATE` 串行写入独立的逻辑迁移账本，并校验受管理对象。
- 首条共享迁移 `0049_conversation_role_sequence` 为会话列表按角色查询最新消息提供索引。新增对象若涉及 PostgreSQL 基线已跟踪的表，需要更新基线的结构跟踪规则。
- `0050_agent_chat_receipts` 为两端加入聊天准入回执表。Core 管理请求指纹与重放，迁移只管理表、唯一键及随会话或消息删除的外键。

`src/postgres/test-fixtures/` 保留部分供测试使用的 DDL 夹具。测试仍通过原有子路径访问，正式迁移清单只加载当前基线和逻辑迁移。

开发验收使用临时 SQLite 文件和隔离 PostgreSQL schema。提供专用测试数据库地址后，两端可用同一条命令验收。

```sh
: "${GUGU_WEBUI_TEST_DATABASE_URL:?请配置隔离 PostgreSQL 测试库}"
pnpm --filter @gugu/database build
pnpm --filter ./apps/web-host exec node --import tsx --test tests/migrations/logical.test.ts
```

### 表结构与升级验收

领域定义字段与生命周期的意义。Database 维护类型化表定义和强制约束。统一 ID、时间、JSON、可空性和序号在代码中的表示。物理列类型、加锁方式和索引可按引擎选择。owner、唯一标识、序号和并发控制字段保持显式，版本化消息载荷和引擎外的扩展数据可用 JSON。

每个部署独立应用自己的数据库迁移。跨两库的同一版本验收在隔离环境执行，两端分别记录迁移结果。发布前用上一已发布版本的库验证升级，检查消息归属、幂等键、Run 和待处理任务均可读取恢复。

历史记录见[数据库基础层实施计划](../../docs/architecture/_archive/database-implementation.md)。

## 定时任务数据适配

`@gugu/database/scheduled-tasks` 导出一次性和周期任务仓储、触发收据、SQLite 租约，以及列表和删除 SQL。查询接受经过调用方校验并按数据库编码的 owner。停用、删除的关联更新通过回调复用原事务，调用方负责工作区授权、索引更新和提交后通知。
