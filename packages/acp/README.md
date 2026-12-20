# @gugu/acp

本页记录外部编码 Agent 的接入设计。当前公开入口 [src/index.ts](src/index.ts) 只导出协议定义。内置 Searcher 的派单和报告交付使用 [Core 子 Agent 运行时](../../docs/agent/13-SUBAGENT.md)。

下文的 ACP Client、会话池、权限裁决和任务编排属于[分阶段规划](#十分阶段路线)。

---

## 一、定位与角色

ACP（Agent Client Protocol）把 LSP 的解耦模式搬到了 AI agent 上：agent 实现一次，就能在多个宿主里用。

**命名与直觉相反**：

| 角色 | 谁提供 AI 能力 | 咕咕扮演 |
| --- | --- | --- |
| **Client** | 提供界面与人机交互 | **咕咕** |
| **Agent** | 提供 AI 能力 | Codex、Claude Code |

所以「咕咕做 ACP」有三件不同的事，价值完全不同：

| 方向 | 咕咕扮演 | 场景 | 复用现有资产 | 判断 |
| --- | --- | --- | --- | --- |
| **A. ACP Client** | Client | 咕咕里开 Codex / Claude Code 会话，咕咕当主控下发任务 | 高：`packages/sandbox`、`packages/fs`、`packages/core/src/agent/tools/confirmation.ts` | **本包的目标** |
| **B. MCP Server** | Server | 咕咕把自己的工具暴露给外部 agent | 中：已有 MCP 客户端，缺服务端 | 独立推进，见文末 |
| **C. ACP Agent** | Agent | 在 Zed 等编辑器里用咕咕当 agent | 中 | 暂缓 |

本包只做 A。

---

## 二、分层：协议只管通信，状态必须落自己的数据层

ACP 的协议面只到：

```
initialize → authenticate → session/new → session/prompt → session/update → session/cancel
```

**它不提供**：跨天持有会话、agent-to-agent 委托、预算与配额控制、无人值守发起、任务依赖编排。

「主控」由三层叠成：

| 层 | 职责 | 归属 |
| --- | --- | --- |
| 传输层 | 和 Codex / Claude Code 说话 | ACP（本包） |
| 会话登记表 | 每个会话是谁、在哪、上次讲到哪、下一步接什么 | **咕咕自己的数据层** |
| 编排层 | 会话之间的依赖、注入、并行、结果回流 | **咕咕自己** |

### 关键约定： ACP sessionId 不是长期句柄

ACP 的 `sessionId` 依附于一个活着的 agent 进程。咕咕**不**拿它当长期句柄，而是持自己的 agent 句柄：

```
咕咕句柄 = { agent 类型, cwd, worktree, mode, 咕咕侧任务 ID }
```

每次需要时用 ACP 的 `session/load`（v1）或 `session/resume`（v2）恢复。`acp_session_id` 只作为恢复用的旁路字段存在。

---

## 三、架构

```mermaid
flowchart TB
  subgraph gugu["咕咕 · 主控侧（ACP Client）"]
    direction TB
    orchestrator["编排层<br/>任务 DAG · 并发闸 · 依赖"]
    registry["会话登记表<br/>acp_sessions 表"]
    bridge["能力桥接<br/>fs / terminal / permission"]
    ctxmgr["上下文注入<br/>MCP server 供给"]
  end

  subgraph procs["外部 Agent 子进程（各独立）"]
    direction TB
    caproc["codex-acp<br/>→ Codex App Server"]
    ccproc["claude-agent-acp<br/>→ Claude Code"]
  end

  subgraph local["咕咕本机能力"]
    direction TB
    sandbox["packages/sandbox<br/>policy + 三平台执行器"]
    fs["packages/fs"]
    guguTools["咕咕工具组<br/>项目 / 日历 / 画布 / 笔记"]
  end

  orchestrator --> registry
  orchestrator --> caproc
  orchestrator --> ccproc
  caproc -->|"session/request_permission"| bridge
  ccproc -->|"session/request_permission"| bridge
  caproc -->|"fs/* · terminal/*"| bridge
  ccproc -->|"fs/* · terminal/*"| bridge
  bridge --> sandbox
  bridge --> fs
  guguTools --> ctxmgr
  ctxmgr -->|"MCP-over-ACP<br/>mcp/message"| caproc
  ctxmgr -->|"MCP-over-ACP<br/>mcp/message"| ccproc
  registry -.->|"session/load · resume · fork"| caproc
  registry -.->|"session/load · resume · fork"| ccproc
```

---

## 四、协议方法映射

### Agent → Client（需咕咕实现并裁决）

| ACP 方法 | 咕咕落点 | 备注 |
| --- | --- | --- |
| `session/request_permission` | `packages/core/src/agent/tools/confirmation.ts` + `agent/interactions/*` | ACP option 列表 → 咕咕确认卡；拒绝必须真正阻断 |
| `fs/read_text_file` | `packages/fs` | 路径必须落在已授权 workspace 根内 |
| `fs/write_text_file` | `packages/fs` | 破坏性确认 + 未知态回执 |
| `terminal/create` | `packages/sandbox` + `desktop-terminal.ts`（node-pty） | 绑定 `ExecutionGrant` |
| `terminal/output` | 同上 | |
| `terminal/release` | 同上 | |
| `terminal/wait_for_exit` | 同上 | |
| `terminal/kill` | 同上 | |
| `elicitation/create` | `agent/interactions/*` | 结构化提问 → 咕咕交互卡 |

### Client → Agent

`initialize` → `authenticate`（可选）→ `session/new` → `session/prompt`，可选 `session/cancel`、`session/set_mode`、`session/load`、`session/resume`、`session/fork`。

### 通知

`session/update` → 咕咕流式消息：`agent_message_chunk`、`tool_call`、`tool_call_update`、`plan`、`available_commands_update`、`current_mode_update`。

---

## 五、权限：两层，不能只做一层

**第一层 · Agent 自带**

Codex 有自己的 `approval_policy` 与 Landlock / Seatbelt 沙箱；Claude Code 有自己的 `canUseTool` 回调与 `settings.json` 里的 allow 规则。

**第二层 · 咕咕作为 Client 裁决**

ACP 的 `session/request_permission` 抛给咕咕，咕咕按现有 `confirmation.ts` 流程裁决。

### 这里有一个真实缺口

Agent 的 allow 规则会让某些调用**根本不发权限请求**。Anthropic 文档原话："Auto-approved tools never reach canUseTool"——没有回调就没有 ACP 请求，咕咕这一层就漏了。

因此：

> **真正的安全边界必须落在文件系统层，不在提示词层。**

- 咕咕 spawn agent 时给的 `cwd` 限定在已授权 workspace 内
- `packages/sandbox` 的 `readonlyPaths` / `readwritePaths` / `destructive` 确认是硬约束
- 默认以受限模式起会话（全权限模式必须是显式选择项，不是默认值）

这与「不可协商项从提示词约束转为代码层硬约束」是同一条原则。

### 并行写冲突

两个 agent 同时改同一文件会产生合并冲突。对策是**每个 agent 一个 git worktree**，由咕咕分配并记入会话登记表；agent 只管在 `cwd` 里干活。

---

## 六、上下文注入：MCP-over-ACP

这是本方向区别于「终端多路复用」的核心价值。

机制：咕咕在 `session/new` / `session/load` 的 `mcpServers` 中声明一个 `type: "acp"` 的 server；Agent 发现它后，把 MCP 请求（`tools/list`、`tools/call`）通过 `mcp/message` 发回咕咕**已有的 ACP 连接**，不需要另开端口。

能力声明：

- v1：`agentCapabilities.mcpCapabilities.acp: true`
- v2：`capabilities.session.mcp.acp: {}`

效果：Codex / Claude Code 在自己的进程里干活，但调用的工具是**咕咕的工具**。

### 阻塞项

**咕咕目前只有 MCP 客户端，没有 MCP 服务端。**

| 已有 | 位置 |
| --- | --- |
| MCP HTTP 客户端 | `packages/core/src/mcp/sdk-client.ts` |
| MCP stdio 客户端 | `apps/web-host/src/modules/mcp/stdio-client.ts` |
| MCP server 配置与管理 | `packages/core/src/mcp/server-*.ts`、`agent/tools/mcp-management/` |
| **MCP 服务端** | **缺失** |

「上下文注入」必须先补 MCP 服务端。这是方向 B，**与本包并行推进**。

### 暴露给外部 agent 的工具分级

| 工具组 | 暴露 | 理由 |
| --- | --- | --- |
| 项目 / 阶段 / 待办 | ✅ | 推进 workflow 阶段 |
| 日历 / 截止 | ✅ | 排期 |
| 画布 | ✅ | 关系图 |
| 笔记 / 知识 | ✅ | |
| 全局搜索 | ✅ | |
| 工作区文件 | ⚠️ | 必须走 workspace 授权根 |
| IM 群消息 | ❌ | 隐私 + 提示注入面 |
| Shell | ❌ | 走 ACP terminal 能力，由 sandbox 裁决 |
| 邮件 / 联系人 | ❌ | 第三方账号凭据 + 他人隐私 |

---

## 七、数据模型

新增表（`packages/database/src/schema.ts`）：

```ts
interface AcpSessionTable {
  id: Generated<number>
  owner_id: string
  agent: string                 // 'codex' | 'claude' | 其他适配器
  cwd: string
  worktree_path: string | null
  mode: string                  // 受限模式默认，全权限需显式选择
  acp_session_id: string | null // ACP 侧 ID，仅用于恢复
  status: string                // idle | running | waiting_permission | closed | unknown
  last_task_id: string | null
  updated_at: string
}
```

**状态语义**：`unknown` 是必需值。进程崩溃、状态查不到，都是 `unknown`，不能伪装成普通失败，更不能自动重发——这与现有工具规范一致。

---

## 八、Agent 工具组（规划）

新增 `packages/core/src/agent/tools/acp/`：

| 工具 | 作用 |
| --- | --- |
| `acp_agent_list` | 列出可用 agent 与状态 |
| `acp_session_open` | 起会话：agent + cwd + 模式 + 初始 prompt → 返回句柄 |
| `acp_session_dispatch` | 向已有会话下发任务，支持队列与并发上限 |
| `acp_session_status` | 状态、上下文用量、最后活动时间 |
| `acp_session_close` | 关闭并归档 |
| `acp_workflow_run` | 跑任务 DAG（节点 = 会话，边 = 依赖） |

**执行位置建议**：`packages/core/src/runtime/`，而非 tools 层。这些工具要 spawn 长驻子进程，与 `desktop-terminal.ts` 的 pty 会话管理是同类问题（生命周期、崩溃回收、未知态）。

### 编排层形状

采用 `defineFlow` / `decision` / `checkpoint` 形状（节点、边、条件分支、检查点），不自造 DSL 关键字。

---

## 九、目标生态

| Agent | 适配器 | 协议 | 会话能力 |
| --- | --- | --- | --- |
| Codex | `@agentclientprotocol/codex-acp` | v1 + v2 | `session/new`、`session/load`、`session/set_mode`、子 agent session、session cursor / fork |
| Claude Code | `@agentclientprotocol/claude-agent-acp` | v2 Preview | v2 全套：`session/list`、`session/resume`（带 replay）、`session/fork`、`session/status`、`session/options`、`session/set_title`、subagents |

两者都支持客户端提供的 MCP server（stdio / HTTP / MCP-over-ACP）。

**已知排障点**：`codex-acp` 内部启动 Codex App Server 再做双向翻译。此前 Codex 任务派发时 `thread/list` 返回空的问题，**大概率会在这条通道重现**，接入时需预留排障预算。

---

## 十、分阶段路线

| 阶段 | 内容 | 完成判据 |
| --- | --- | --- |
| **0** | 协议层 + stdio transport + `initialize` / `session/new` / `session/prompt` / `session/update` | 能起 `codex-acp` 子进程，跑通一次 prompt 往返并看到流式输出 |
| **1** | `session/request_permission` → `confirmation.ts`；fs 两件 → `packages/fs` | agent 想写文件时弹咕咕确认卡，拒绝能生效 |
| **2** | terminal 五件 → `packages/sandbox` | agent 跑命令受 sandbox 约束，不能越 workspace |
| **3** | 会话登记表 + `acp_*` 工具组 | 能跨天恢复一个会话并继续下发任务 |
| **4** | 咕咕 MCP 服务端 + MCP-over-ACP 注入 | agent 在会话里能调咕咕工具推进项目阶段 |
| **5** | 编排层 + worktree 隔离 | 能跑「Codex 实现 → Claude 评审 → 咕咕推进阶段」的多 agent 流程 |

阶段 0–3 是一个完整可用的东西，全在本机同权限域，不涉及服务端化、不涉及权威计量。

阶段 4 独立有价值，可与 0–3 并行。

---

## 十一、明确不做

- **不做 agent-to-agent 直连**：Codex 与 Claude Code 之间经咕咕中转（结果回流 → 咕咕再下发）。ACP 明确 agent 之间不直接通信，由 host 编排。
- **不把「主控」做成另一套 DSL**：编排沿用既有 flow 形状。
- **不默认开全权限模式**：权限模式是显式选择项。
- **不让 agent 自己管 worktree**：由咕咕分配并记录。
- **不改 `packages/sandbox` 的安全语义**：ACP 只是又一个调用方。

---

## 十二、参考

- ACP 协议：https://agentclientprotocol.com/protocol/v1/overview
- ACP schema：https://github.com/agentclientprotocol/agent-client-protocol
- Codex 适配器：https://github.com/agentclientprotocol/codex-acp
- Claude Code 适配器：https://github.com/agentclientprotocol/claude-agent-acp
