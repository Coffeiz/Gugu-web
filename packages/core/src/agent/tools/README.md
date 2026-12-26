# Agent 工具开发规范

本目录承载工具定义、输入契约和执行适配。按领域组织工具组，生产可用性还取决于宿主端口、会话授权和运行时装配。

## 工具组

| 工具组 | 契约与字段 |
| --- | --- |
| 日历 | [calendar](./calendar/README.md) |
| 画布 | [canvas](./canvas/README.md) |
| 联系人 | [clients](./clients/README.md) |
| 历史对话 | [sessions](./sessions/README.md) |
| 邮件 | [email](./email/README.md) |
| 文件与附件 | [files](./files/README.md) |
| 站内搜索 | [global-search](./global-search/README.md) |
| 即时通讯 | [im](./im/README.md) |
| 知识 | [knowledge](./knowledge/README.md) |
| MCP 管理 | [mcp-management](./mcp-management/README.md) |
| 记忆 | [memory](./memory/README.md) |
| 媒体生成 | [media-generation](./media-generation/README.md) |
| 元工具 | [meta](./meta/README.md) |
| 笔记 | [note](./note/README.md) |
| 总览 | [overview](./overview/README.md) |
| 项目 | [projects](./projects/README.md) |
| 定时任务 | [scheduled-tasks](./scheduled-tasks/README.md) |
| 联网搜索 | [search](./search/README.md) |
| Shell | [shell](./shell/README.md) |
| 技能管理 | [skill-management](./skill-management/README.md) |
| 子 Agent | [subagent](./subagent/README.md) |
| 时间 | [time](./time/README.md) |
| 撤销 | [undo](./undo/README.md) |
| 网页读取与下载 | [web](./web/README.md) |
| 工作区 | [workspaces](./workspaces/README.md) |

每组以 `index.ts` 为入口。小组可直接定义工具，涉及独立端口、事务或共享解析时再拆文件。每组 README 记录工具名、输入字段、返回形状、授权、确认、宿主依赖和失败语义。以注册器暴露的 Schema 和实际校验为准。

## 模型可见的工具结果

工具返回结构化的 `ToolResult.value`。如完整结果与模型需要的内容不同，提供 `modelValue`。不要预先把对象序列化成字符串，也不要在工具或宿主中拼接展示文本。下文各工具契约中的 JSON 描述内部数据。

普通续轮、分支、历史压缩与聊天工具详情共用[结果格式化器](../providers/tool-result-format.ts)。模型收到的文本遵循以下约定。

- 首行写 `[tool_result]工具名 · 状态`。字段沿用契约中的英文原名和大小写，写成 `[field]value`。不维护翻译表，不翻译正文、用户数据或外部工具的自定义键。
- 对象缩进两格，数组按原顺序用 `[1]`、`[2]` 分项。顶层数组和标量分别用 `[items]`、`[value]`。保留 `0`、`false`、`null`、`""`、`[]` 和 `{}` 的区别。多行正文和终端输出使用比正文中最长连续反引号更长的代码围栏。
- 保留完成下一步需要的标识、版本、候选项、分页、截断标记、错误和纠正建议。批量结果逐项保留状态。图片、音视频和调用配对沿用原生协议。历史、检查点、审计和撤销仍读取结构化数据，禁止反向解析展示文本执行业务操作。

```text
[tool_result]create_project · success
[project_id]42
[name]作品集改版
[stage_details]
  [1]
    [key]s0
    [label]初稿
    [todo_count]2
```

### 可按行编辑的正文

- 提供按行写入能力时，配套的详情读取工具向模型只展示一份带行号的 `[content]`，使用[共享物理行规则](../../shared/physical-lines.ts)。行号从 1 开始，格式为 `L行号:原文`。冒号后不补空格，原始缩进照留。标题、空行和代码围栏均计数，编辑器自动折行不计数。
- 范围读取沿用原文绝对行号。CRLF 只算一个换行，末尾换行不额外生成一行。带行号视图统一用 LF 分隔，内部原文保留原始换行。空正文返回空字符串。
- 行号仅用于定位。写入时按工具契约传入数字范围、原文校验值和版本，不能把展示前缀写回。冲突后重新读取。回归测试应覆盖空行、缩进、范围起点、混合换行和原文不匹配。
- 搜索摘要、普通命令输出和只支持全文替换的内容无需加行号。笔记示例见 [note_get](./note/README.md#note_get)。

### 字段审计

仅对内置工具的指定路径裁剪。其他工具默认保留业务字段，动态 MCP 结果不套用内置字段规则。新规则须同时测试应省略与不能省略的情况。

| 工具或场景 | 模型可省略的字段 | 判断依据 |
| --- | --- | --- |
| 内置工具 | 顶层 `ok`、`success`、`status` | 仅省略与首行一致的值，任务运行状态、子项和冲突信息保留 |
| 内置工具报错 | 同名 `tool`、`_schema_recovery` | 工具名见首行，定义恢复由运行器负责，保留 `issues` 和 `next_action` |
| 等待交互 | `pending: true`、`interaction_id` | 首行标记 `waiting`，宿主负责恢复交互，保留 `kind` |
| `use_skill` | `_capability_usage` | 加载去重、内容摘要与归属指纹仅供运行器使用 |
| `search_tools` | `results[].schema` | 沿用独立定义事件和 `schema_in_context`，避免重复注入 |
| `shell` | `scope`、`network_access` | 宿主执行策略，保留退出码、输出、超时与错误 |
| `shell`、`background_task` | 回执及任务列表 `items[]` 中的 `run_id`、`tool_call_id`、`max_runtime_seconds`、`idle_timeout_seconds` | 用 `task_id` 查询或取消。计时快照仅供宿主使用，旧回执回放时同样隐藏。不得改写日志正文或外部工具的同名字段 |
| `create_project` | `stages` | 只在与 `stage_details[].label` 逐项相同时省略 |
| `note_get` | `node.content_md`、`content_plain`、`preview`、旧 `numbered_content` | 从原始 Markdown 生成唯一的 `node.content`，保留版本、关系和引用。精确替换和行编辑共用这份正文 |
| `note_search`、`note_create`、`note_update`、`note_restore` | `matches[]` 或 `note` 中的 `preview`、`content_plain` | 仅在有非空 `content_md` 时省略 |
| `get_upcoming`、`list_recent_attachments` | `count` | 仅当与返回条数相等时省略 |
| `global_search`、`group_context_search` | 分别为 `query`、`keyword` | 仅当 `queries` 已含完全相同的值时省略 |
| `list_mail` | 空的 `accounts`、`unavailable_accounts`，为零的 `marked_read`、`mark_read_failed`，列出账号时的空 `items` | 保留无匹配邮件时的空列表、异常账号、非零计数和操作所需的 `account`、`validity`、`uid` |

## 删除操作的确认门

桌面端和 Web Host 共用 [reversibleApprovalMode](./confirmation.ts)。下表只适用于已经获得工具和资源访问权的运行。普通模式逐次确认，缺少自动批准能力时也逐次确认。

| 操作 | 自动模式 | 恢复依据 |
| --- | --- | --- |
| 文件移入回收站、恢复文件或目录 | 自动批准 | 系统废纸篓或文件库回收站 |
| `delete_event` | 自动批准 | 事务内软删事件、停用关联提醒并登记撤销快照 |
| `delete_skill` | 自动批准 | 仅当前用户的文件技能，保留完整包和撤销记录 |
| 永久删除、清空、删除联系人、画布、便签或关系 | 仍需确认 | 当前工具没有完整撤销链路 |
| 删除知识条目 | 仍需确认 | 保留历史记录不能保证一键恢复检索状态 |

自动批准只省去新操作的交互。工具保留 `destructive: true`，已有确认必须核验并在事务内单次认领回执。宿主提供可信模式设置和运行授权，模型参数不能授予权限。写入前复核用户、运行和目标版本，技能还要在锁内复核包摘要。结果不明时先查操作收据。新增自动批准项应同时验证可恢复性、拒绝授权及模式切换后的回执校验。


磁盘回收站由 Web Host 注入，包含 `list_trash`、`delete_item`、`restore_item` 和 `permanent_delete`，见 [回收站工具定义](../../../../../apps/web-host/src/modules/agent/tools/trash/disk.ts)。

## 注册与配置

`contracts.ts` 定义 `ToolDefinition`、`ToolGroupDefinition` 和可信调用范围；`registry.ts` 提供 `registerGroup`、`register`、`configure`，并实现现有运行循环的 `ToolPort.plan/dispatch/reconcile`。Host 工厂按 `clients`、`projects`、`overview` 等领域调用组注册，调用方可用 `configure({ groups: { overview: false } })` 禁用整组，也可单独禁用工具。

`registry.ts`、`confirmation.ts` 处理权限投影与确认绑定；`definition-schema.ts`、`normalize-input.ts`、`input-errors.ts`、`meta/search-tools.ts` 以及日期辅助处理共用输入契约。这些是基础设施，不包含领域查询。公共出口为 `index.ts`，不保留旧文件路径的转发层。

工具组按领域注册，与 `agent/skills/` 的按需文档加载相互独立。技能正文、工具说明和前端参数都不能授予权限。

## 执行边界

1. Schema 描述模型可见参数；注册期固定定义，dispatch 使用统一归一化与校验，再调用领域处理器。参数默认值、非法输入和结果结构由 Node 2.0 契约定义。
2. owner、session、调用坐标、时区、平台能力、凭据及授权根来自可信 Host；发现和每次执行重新检查权限。缺领域服务或后端时不注册，缺子能力时明确不可用，不返回假空结果。
3. 业务读写复用共享领域服务或真实执行端口。文件复用授权和 `packages/fs`，执行复用 `packages/sandbox`；不在工具中复制数据库业务或回退到任意宿主执行。
4. `effect: 'write'` 不是危险确认。destructive 工具需精确目标、持久可信确认与现有执行链；当前注册器会拒绝未闭合的 destructive 工具。提交未知返回 `unknown`，不得伪装普通失败或自动重发。
5. 项目修改使用 `projects/mutation-port.ts` 的持久收据适配；同事务定位/CAS/Undo，恢复仅查收据。仅apply桥接是测试/底层原型，Host不得据此开放。目录与SQL跨存储未知状态保留unknown，由Host恢复，不自动重放。
6. 只读查询响应取消，等待底层释放资源后再结束；不让取消后的结果进入模型上下文。可见错误脱敏，不记录用户正文、原始异常或凭据。

## 回归与完成标准

测试放在 `packages/core/tests/agent/tools/` 并登记 suites 与测试元数据。优先经过真实注册器、领域服务和临时数据库，验证 owner、参数、结果、错误、副作用、取消、并发和确认边界；关键切片再经过 Agent 续轮验证模型接收的结果。Host 测试覆盖能力缺失、发现后撤权和真实装配边界。

用共享行为契约验证工具，再分别核对宿主实际装配与持久化。测试替身、真实服务和生产 Run 的验证范围要分开记录。

画布创建复用共享Mind服务，画布/Undo/调用收据共用事务；`canvasCreation`、`canvasPlaceableSearch`和`skillMetadata`由可信Host分别注入，缺后端不开放。提交未知只查收据；事件当前best-effort，不把通知当提交证明。

`canvasEdits`复用Mind批量用例，后项失败或取消整批回滚；布局和移除保留节点正文，正文编辑只允许canvas_note。调用收据与修改/Undo同事务，恢复只查收据。旧Agent允许操作仍存活但节点已有墓碑的条目，此能力由可信适配显式开启，普通Web查询不据此放宽。

`canvasBatch`复用同一事务中的Mind编辑用例，最多20项，按request_id绑定owner/画布收据；delete_note由Core先解析固定便签/视图集合与版本摘要再进入持久确认，并在业务事务内claim。Host未注入真实gate/claim时不注册；当前 Core 行为测试使用合成 gate，只证明适配边界，不代表生产确认接入或完整 Node 生产验收。

新增便签/引用放置由`canvasPlacements`显式启用；连接和端点由`canvasRelations`启用。原`canvasEdits`不自动扩大能力。放置复用Mind共享世界坐标用例，非法坐标不回落；连接复用同一几何端点规则，显式自定义端点须声明，不能按节点ID猜左右。

普通note生命周期由可信`noteLifecycle`能力启用，复用共享CAS、Undo和持久收据；`note_undo`按创建时间/ID选择最近gugu记录，同调用恢复只查原收据，不能重选下一条。画布便签不走此组删除/恢复，永久删除仍需独立危险确认链。
