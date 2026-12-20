# 子 Agent 运行架构

[English](en/13-SUBAGENT.md) · [专题索引](00-INDEX.md) · [运行循环](03-AGENT-LOOP.md)

主 Agent 将任务委派给同一用户、同一主会话下的内部子会话。子会话有自己的历史和 checkpoint。Web Host 与 Desktop 共用 Core 的委派服务和 Canonical Runner，各自负责调度、模型绑定和权限校验。目前内置角色为 Searcher。

用户要求比对两份文档时，主 Agent 可以把证据核对交给 Searcher，自己整理交付要求。派单回执只表示任务已登记，最终答复要区分已验证结论与未确认事项。

```mermaid
flowchart TB
  U[用户要求比对两份文档] --> P[主 Agent 确定核对范围]
  P --> C[Core 校验角色和授权引用]
  C --> D[持久化派单与子会话绑定]
  D --> H[宿主调度子运行]
  H --> S[Searcher 读取授权资料]
  S --> I[提交结果到父会话收件箱]
  I --> R[主 Agent 汇总结论并回复用户]
```

## 如何选择协作方式

已有的两个工作会话之间交接文本，使用[跨会话工具](05-TOOLS-AND-SKILLS.md#跨会话工具)。需要拆分任务、等待子任务或继续同一个子任务时，使用下述委派流程。`childId` 只在对应父会话内解释，不能传给 `session_read` 或 `session_send` 代替会话编号。

## 身份与授权

- `childId` 是父会话内唯一的短 ID。它首次生成于子执行 UUID，之后沿用。每次启动或续聊都有自己的执行 ID，父会话通过 `agent_subagent_conversations` 找到该短 ID 对应的子会话和最新执行。
- 子 Agent 继承父 Run 的模型绑定。可使用的工具由角色预设和宿主运行时共同决定。Searcher 使用只读研究工具，文件读取依赖可验证的授权引用，Shell 可用时遵循宿主的确认规则。Web Host 的 IM 附件目前未接入 Searcher 文件引用。
- Web、Desktop 和授权的 IM 主人私聊共用委派工具和目录提示词。IM 群聊和非主人私聊没有派单权限。子任务只收到委派输入、授权引用及自己的历史。

| 边界 | 主 Agent | Searcher |
| --- | --- | --- |
| 身份 | 宿主提供 owner 和父会话 | 仅允许 `builtin:main` 委派，独立执行 ID |
| 上下文 | 选择任务与材料 | 使用自己的历史，不能凭短 ID 读取父会话 |
| 工具 | 受当前场景和授权限制 | 预设检索、网页搜索与抓取，其他能力由宿主按授权装配 |
| 通信 | 派单、追加、等待、检查和取消 | 通过 `agent_message` 向父级发消息，不能递归派单 |

## 派单与恢复

`agent_message({action:"spawn", …})` 先持久化交付记录、子会话绑定和加密执行材料，再返回已排队状态。派单以父 Run 和工具调用 ID 防重，调度器按已登记执行领取。互不依赖的任务可并行派出。

Web Host 用 Redis 唤醒调度器，并由持久扫描处理漏掉的通知和重启恢复。Desktop 使用 SQLite 准入记录扫描新任务和恢复任务。两个宿主都以原执行 ID、checkpoint 和租约接续，子任务恢复时不会重新派单。

| 操作 | 行为 |
| --- | --- |
| `agent_message(send)` | 通过短 ID 向活动执行追加消息。已完成的子会话可从新的父 Run 开始下一次执行，沿用子会话历史。 |
| `agent_wait` | 按 `childId` 等待状态变化。报告正文由运行时回投，收件箱由运行时管理。 |
| `agent_cancel` | 请求取消当前子执行，保留子会话与历史。父 Run 的取消也可级联。 |
| `agent_inspect` | 查看子会话列表、执行状态和轮次摘要。查看摘要不会消费报告。 |

## 等待与会话收件箱

```mermaid
sequenceDiagram
  participant P as 主 Agent
  participant C as Core
  participant H as 宿主调度器
  participant S as 子 Agent
  P->>C: 派单并附授权引用
  C-->>P: 返回 childId 和排队状态
  H->>S: 领取已登记的执行
  P->>C: 等待指定 childId
  alt 子运行完成
    S->>C: 提交终态和报告
    C-->>P: 恢复或唤醒后交付报告
  else 等待到期
    C-->>P: 返回超时，子运行继续
  end
```

### 等待与恢复路径

```mermaid
flowchart TB
  A[主 Agent 等待子任务] --> B{任务仍在排队或运行吗}
  B -->|否| C[读取已有状态]
  B -->|是| D{宿主启用后台等待吗}
  D -->|否| E[保存检查点并暂停原 Run]
  D -->|是| F[结束当前 Run 并登记等待]
  E --> G[完成或到期后续跑原 Run]
  F --> H[完成或到期后领取记录并调度唤醒]
```

- 桌面聊天在 `desktopChat && !imSession` 时启用后台等待。Web Host 按委派端口装配。后台等待和父 Run 终态同事务保存，领取和唤醒入队也在同一事务内完成。重放不会延长原期限。
- 优先查当前父 Run 的交付记录。跨 Run 等待只在同一父会话内查找，并要求原派单启用 `allowBackgroundReport`。这个标记和宿主是否启用后台等待分别判断。
- `childId` 为 8 位小写十六进制。每次派单最多附 32 个资源引用。`agent_inspect` 可按轮次查看，或取最近 1–5 轮。`timeout` 为 1–600 的整数秒，省略时不设置该等待的截止时间。
- 例如等待 30 秒，到期时仍在运行就返回超时，不能据此重新派单。若领取后台记录时已进入终态，则按完成处理，再区分 `completed`、`partial`、`failed` 和 `cancelled`。授权被拒时检查角色与资源引用，回执丢失时先检查原执行。

子任务终态和加密报告随持久化提交。未读报告和子 Agent 发给父会话的进度消息按 owner 和会话读取，来源 Run 仍用于授权、追溯和解密。发给子 Agent 的追加指令仍绑定目标执行。父 Agent 保存已吸收结果的 checkpoint 时，同事务登记已读，已读条目自动退出未读索引，加密报告和防重记录继续保留。

### 历史清理

Web Host 和桌面按账号、父会话分别排序，以当前交付更新时间倒序排列，同时间按短 ID 倒序。最近 20 个子会话保留，第 21 个起才检查是否可清理。仍有活动执行、嵌套子会话、等待、未消费报告或未读消息的记录会跳过。因此实际数量可以超过 20。每次最多清理 100 个符合条件的子会话及相关交付、消息。这是按数量清理，没有固定天数的 TTL。

## 消息展示和 IM 投递

应用内可查看委派工具活动和独立的子 Agent 报告。IM 投递使用主 Agent 的正文，过滤内部子 Agent 工具详情和结果。QQ 流式投递仍保留无正文的工具调用边界，用它结束上一轮正文，让用户在子任务尚未返回时就能收到进度说明。

Desktop 继续观察处于内部等待的 Run，直到终态、需要用户处理的交互或连接断开。内部等待可以由子任务交付继续推进。

## 源码入口

- [工具与输入限制](../../packages/core/src/agent/tools/subagent/index.ts)
- [角色预设](../../packages/core/src/agent/subagent/searcher/definition.ts)
- [委派与续聊](../../packages/core/src/agent/subagent/service.ts)
- [交付与等待目标](../../packages/core/src/agent/subagent/delivery-store.ts)
- [运行循环](../../packages/core/src/agent/runner/loop.ts)
- [后台等待](../../packages/core/src/agent/subagent/background-wait.ts)
- [清理条件](../../packages/core/src/agent/subagent/retention.ts)
- [服务端装配](../../apps/web-host/src/startup/agent.ts)
- [桌面调度](../../apps/desktop/src/main/agent/runtime/subagent-runtime.ts)
