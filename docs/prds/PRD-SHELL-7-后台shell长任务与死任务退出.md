# PRD：后台 Shell 长任务、GuguChat 状态呈现与死任务退出机制

> 状态：已完成（三期）。macOS 桌面与 Linux Web Host 已验收，Windows 实机未测。
> 修订：2026-12-26 取消工具参数 `max_runtime_seconds`，统一使用 `timeout`；后台任务的自动销毁上限由平台按本次生效值执行，不再由模型单独设置。
> 最近更新：2026-12-26

- **日期**：2026-12-23
- **适用范围**：Web Host（`apps/web-host`）、桌面端（`apps/desktop`）、共享层（`packages/core`、`packages/sandbox`、`apps/ui`）
- **关联现状**：同步 `shell` 超时上限已统一放宽至 `1800s`（默认 `180s`），异步唤醒基础设施（`agent_inbox` / `agent_wait`）已就绪。

---

进程退出、日志访问及超时清理归本文。[AGENT-7](PRD-AGENT-7-目标任务生命周期与续跑.md) 负责目标是否继续，[AGENT-8](PRD-AGENT-8-可组合上下文与子Agent运行时.md) 负责父子会话通信。收到唤醒事件后仍须核对进程的真实退出状态。

## 1. 背景与问题

同步 `shell` 虽然已放宽至 30 分钟，但在真实构建、全量测试、打包和长耗时脚本场景下仍有三个明显缺口：

1. **阻塞会话与租约**：长任务占据当前 Run 的同步执行，期间无法并行处理其他事项，也不易向用户汇报进展。
2. **用户缺少可见状态与控制入口**：任务一旦在后台跑起来，如果 GuguChat 中没有清晰的状态条、日志入口和停止按钮，用户不知道是否仍在运行。
3. **死任务无法自愈**：构建脚本等待交互输入、网络挂起、子进程死锁或宿主异常退出时，任务可能永远停留在 `running` 状态。

---

## 2. 目标与非目标

### 目标
- **异步后台执行**：复用现有 `shell` 安全策略与确认门，支持 `background: true` 立即返回 `task_id`，显式等待后通过 `agent_inbox` 唤醒原会话。
- **双端共享契约**：在 `packages/core` 维护统一的工具契约、任务状态机、摘要投影和存储端口，Web Host 与桌面端各自提供进程宿主适配器。
- **GuguChat 统一可视化**：右上角管理活跃任务，在原工具结果中回看输出。
- **可靠的死任务退出机制**：通过多层看门狗（硬上限、静默无输出检测、心跳/PID 存活核对、重启恢复、人工终止）确保任何任务都不会无限 `running`。

### 非目标
- 第一期不做跨设备任务迁移或分布式任务队列。
- 第一期不支持常驻守护服务（如长期运行的 dev server）；如确需常驻，后续单独设计受控预览服务。
- 不通过后台任务绕过 `shell` 的 `sandbox`/`system` 授权、命令策略或确认门。

---

## 3. 核心架构与工具契约（共享层优先）

### 3.1 工具定义（`packages/core/src/agent/tools/shell/`）

1. **扩展现有 `shell` 工具**
   - 新增可选字段：`background?: boolean`（默认 `false`）
   - 使用 `timeout` 指定时限。同步命令接受 0.1 至 1800 秒，默认 180 秒。后台任务接受 1 至 7200 的整数秒，默认 3600 秒。超出范围或传入后台小数秒时，在任务入库前拒绝调用。
   - 后台不再暴露独立的自动销毁上限参数。模型请求的 `timeout` 即该任务的最长运行时间，到点由平台终止。
   - `idle_timeout_seconds` 由 Core 统一确定，仅在任务记录中保存。工具输入不接受该字段，启动回执也不返回它。
   - 同步模式（`background: false`）保持现有行为不变（默认 `180s`，上限 `1800s`）。
   - 后台模式立即返回：
     ```ts
     {
       task_id: string,
       status: 'queued' | 'running',
       description: string,      // 来自 shell 的简短操作目的，不含敏感路径/命令原文
       started_at: string | null, // 拉起成功时的 ISO 时间，排队时为空
       max_runtime_seconds: number, // 本次实际生效的销毁上限快照，不是工具输入
     }
     ```

2. **新增 `background_task` 工具**（统一管理入口，避免工具列表膨胀）
   - `action: 'list'`：列出当前可信 `owner` + `session` 下的后台任务摘要。
   - `action: 'status'`：按 `task_id` 返回 `status`、`exit_code`、`signal`、`elapsed_ms`、`last_output_at`、`termination_reason`、`truncated`。
   - `action: 'logs'`：按 `task_id` 读取任务日志，参数包含 `stream: 'stdout' | 'stderr' | 'both'`、`tail_chars`（默认 `4000`，上限 `20000`）和可选 `offset`。
   - `action: 'cancel'`：停止指定任务整个进程组；若涉及正在运行的任务，须声明合适的确认/权限边界（与当前会话 `owner` + `session` 绑定）。

### 3.2 任务状态机

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: 进程组拉起成功
  queued --> failed: 启动前校验或拉起失败
  running --> succeeded: exit_code === 0
  running --> failed: exit_code !== 0
  running --> timed_out: 达到本次生效的 timeout
  running --> stalled: 静默达到阈值且连续采样确认无活动
  running --> cancelled: 用户或 Agent 主动终止
  running --> interrupted: 宿主/应用重启后进程已不存在
```

- 终态集合：`succeeded`、`failed`、`timed_out`、`stalled`、`cancelled`、`interrupted`。
- 终态**不可逆**：任何后续重复回调、重启扫描或迟到取消都不得覆盖已有终态。

### 3.3 完成唤醒与恢复

- 复用 `packages/core/src/agent/runner/loop.ts` 现有的 `agent_inbox` / `agent_wait` 机制。
- 当任务进入终态时，宿主在事务中完成：
  1. 原子更新任务表为终态（仅 `WHERE status IN ('queued', 'running')`）。
  2. 投递一条结构化完成事件到 `agent_inbox`（含 `task_id`、`status`、`termination_reason`、`exit_code`、`elapsed_ms`）。
- 桌面与 Web 主会话中，空参数 `agent_wait({})` 为当前 Run 的后台 Shell 登记等待，工具批次结束即释放前台。完成回执仅在原用户、原会话消费。若用户正在交流，复用会话调度，空闲后再按需启动新 Run。未显式等待的任务不主动创建新 Run。
- 若宿主在提交前重启，恢复扫描将心跳过期的活跃任务标记为中断并在同一事务投递回执（幂等键：`bg_task_done:${task_id}`）。

---

## 4. 死任务退出与防挂死方案（多层看门狗）

为避免任务因为等交互输入、死锁、网络挂起或孤儿进程而无限 `running`，采用 **5 层退出保障**：

| 层级 | 触发条件 | 动作与终态 | 默认阈值 |
|---|---|---|---|
| **1. 非交互保护** | 拉起子进程时默认关闭 `stdin`（`stdio: ['ignore', 'pipe', 'pipe']`）并注入非交互环境标记（如 `CI=1` 视场景可选） | 避免脚本卡在 `y/n` 提示、密码输入或分页器 | 始终开启 |
| **2. 静默与进程活跃度检测** | 连续 `idle_timeout_seconds` 未收到 stdout 或 stderr 新字节 | 启动整组采样，连续确认无活动才回收进程组并记为 `stalled`。采样不可靠时保持 `running` | 静默阈值 `600s`（10 分钟） |
| **3. 硬运行上限（Hard Wall-Clock Cap）** | 总运行时长达到本次生效的 `timeout` | 强制终止整组进程，终态记为 `timed_out` | 默认 `3600s`（60 分钟），最大 `7200s` |
| **4. 宿主心跳与重启对账** | 宿主周期性（如每 `30s`）核对内存中进程表与数据库 `running` 行；宿主启动时扫描遗留 `queued`/`running` | 进程已消失但库里仍为 `running` → 标记 `interrupted`（不自动重跑） | 周期 `30s` + 启动即扫 |
| **5. 强制回收整组进程（Graceful → Force）** | 任意取消、超时、卡死退出 | 先请求整组退出，宽限 `5s` 后仍存活则强制回收。宿主使用平台原生进程组或作业对象执行；最后兜底关闭日志句柄并落终态 | 宽限 `5s` |

### 第一期双端共享的判定规则

Web Host 和桌面端都调用 `packages/core` 的同一份判定函数。Core 管理计时、采样间隔、连续次数、终态及原因。宿主通过 `packages/sandbox` 提供受管进程组的采样与回收能力，返回进程身份、子进程变化、累计 CPU 时间、I/O 字节计数及采样是否完整。两端不得自行改阈值或根据单次静默直接终止任务。

1. **总时长**从进程组成功启动时算起，排队时间不计入。每次判定先检查硬上限，到达即触发 `timed_out`（`max_runtime`），无需等待采样。新输出、进程活动和查询均不能延长时限。
2. **静默时长**从最近一次收到 stdout 或 stderr 字节算起，从未输出时从启动算起。新字节立即清除采样基线和连续无活动计数，即使日志已截断也一样。查询状态、读取日志和宿主心跳不影响计时。
3. **连续采样**。静默满 600 秒时建立基线，此后每 30 秒比较一次整组数据。任一成员 CPU 时间或 I/O 字节增加、子进程启动或退出，都清零无活动计数并继续观察。仅当连续 3 个完整区间均无活动，且终止前复核仍在运行、没有新输出或活动，才触发 `stalled`（`idle_timeout`）。
4. **采样不可用**。进程身份不明、缺少必要指标、计数回退或采样失败时，清除基线和连续计数，保持 `running` 并在摘要中提示采样受限。恢复后重新建立基线。硬上限和用户取消始终生效。

例如，任务从启动起无输出且整组无活动，最早在第 11 分 30 秒判为停滞。若第 11 分钟收到新输出，下一次静默检查从第 21 分钟开始。若总时限仅 5 分钟，则在第 5 分钟按硬上限终止。

### 额外防呆
- **取消/退出幂等**：同一任务并发触发 `cancel` + `timed_out` 时，以先进入终态的 CAS 更新为准。
- **日志体积上限**：单任务落盘日志上限 `10 MB`（超出后保留头部少量 + 滚动尾部或截断写入并标记 `truncated: true`），防止死循环刷爆磁盘；同时注意：**如果进程持续刷爆日志，会被硬运行上限兜底终止**。
- **桌面应用退出处理**：桌面退出时若存在 `running` 的后台任务，按平台策略优雅终止进程组并标记 `cancelled`/`interrupted`，避免应用退出后留下孤儿构建进程。
- **Web Host 隔离回收**：Web Host 侧统一复用 `@gugu/sandbox` 的进程组和资源限制，确保容器/bubblewrap 层也能完整回收孙进程。

---

## 5. GuguChat 前端显示方案（共享 UI 层）

### 5.1 活跃任务

桌面和 Web Host 共用右上角 Pin 旁的终端按钮，使用无数字角标的图标。面板固定在按钮下方，仅内部列表滚动。没有活跃任务时移除入口。点击后按任务列出名称、进度、耗时和停止按钮。悬停和展开复用设计令牌，尊重减少动效设置。停止需经过统一确认，取消确认不发请求。

### 5.2 输出与历史

点击任务就地展开合并输出，仅在展开时刷新。用户向上阅读时保持滚动位置。任务结束后移出列表。按会话、Run 和工具调用 ID 关联原 Shell 工具行，复用其状态、耗时、输入与结果样式，运行期间仅显示输入，实时输出只在右上角按需查看。任务结束后，展开原工具行时一次展示保留的完整输出。终止原因作为结果标题旁的辅助说明。切换会话时丢弃过期响应。停止、超时、停滞、宿主中断都保留结果。

---

## 6. 数据契约与持久化

已按[双库迁移规范](../../packages/database/README.md)在桌面 SQLite 和 Web Host PostgreSQL 新增 `agent_background_tasks`。创建任务时将两个实际生效的秒数写入该任务行，后续策略调整仅影响新任务。两列保存策略快照，运行中的计时、采样基线和连续计数保留在内存中。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `text PK` | `bg_<uuid>` |
| `user_id` | `text` | 可信 owner ID，所有查询强制限定 |
| `session_id` | `text` | 所属会话 ID |
| `run_id` | `text` | 启动时的 Run ID（用于 `agent_inbox` 唤醒） |
| `tool_call_id` | `text` | 原始工具调用 ID |
| `description` | `text` | 脱敏简短目的（非完整命令原文） |
| `slot` | `integer null` | 活动槽位，用户内唯一，进入终态时释放 |
| `heartbeat_at` | `bigint` | 宿主心跳时间，时间字段均为毫秒 |
| `scope` | `text` | `sandbox` / `system` |
| `status` | `text` | `queued` / `running` / `succeeded` / `failed` / `timed_out` / `stalled` / `cancelled` / `interrupted` |
| `termination_reason` | `text null` | 终态原因编码（如 `idle_timeout`、`max_runtime`、`host_restart`） |
| `pid` | `integer null` | 进程组 leader PID（仅宿主内部回收用，不暴露前端） |
| `exit_code` | `integer null` | 退出码 |
| `signal` | `text null` | 终止信号 |
| `log_ref` | `text` | 加密日志快照，密文只供 Core 解密，不随状态接口下发 |
| `log_bytes` | `integer` | 当前日志字节数 |
| `truncated` | `integer` | 日志是否已截断 |
| `max_runtime_seconds` | `integer NOT NULL` | 总时长上限快照，取本次生效的 `timeout`（未指定时 3600 秒，上限 7200 秒）。不可由工具输入直接设置 |
| `idle_timeout_seconds` | `integer NOT NULL` | Core 内部静默采样阈值，第一期为 600 秒 |
| `started_at` | `bigint null` | 进程组成功启动时间，未启动时为空 |
| `last_output_at` | `bigint null` | 最近一次收到输出的时间 |
| `finished_at` | `bigint null` | 进入终态的时间 |
| `inbox_delivered` | `integer` | 完成事件是否已投递 `agent_inbox` |

---

## 7. 安全与隐私约束

- **禁止绕过确认**：`shell(background: true)` 与同步 `shell` 共用同一份策略与确认门。
- **owner 隔离**：所有读取、日志、取消接口必须基于可信 `ownerId` 校验归属，防止跨用户猜测 `task_id`。
- **日志脱敏**：授权用户查看前台和后台 Shell 输出时保留实际路径，过滤常见凭据。诊断日志和事件不得记录命令正文、真实路径或凭据；任务名只使用经校验的 `description`。
- **错误映射**：底层进程异常统一经 Core/Host 错误映射，不将原始异常抛入常规日志或用户响应。
- **并发限额**：默认单用户并发上限（桌面和 Web Host 统一为 `3` 个，按用户跨会话计数），超限返回明确可读错误，不排队挤爆资源。

---

## 8. 验收标准与测试计划

1. **契约与状态机单测（`packages/core`）**
   - 合法/非法状态迁移、终态不可逆、CAS 并发竞争（`cancel` 与 `timed_out` 同时触发）。
   - `owner` 隔离与跨用户访问拒绝。
   - `inbox_delivered` 幂等补投。
   - 校验工具不接受静默阈值，也不接受 `max_runtime_seconds`；单一 `timeout` 覆盖同步 1800 秒与后台 7200 秒的边界和越界拒绝。SQLite 和 PostgreSQL 回读的策略快照一致。
2. **第一期双端超时与进程回收测试（Core、Sandbox、Web Host、桌面端）**
   - 用可控时钟和同一组采样序列驱动两端，断言判定时刻、终态、原因一致。两端分别实测进程组采样与回收。
   - 全程静默且可确认无活动时，600 秒仍运行，690 秒触发 `stalled`。查询状态与读取日志不推迟判定。
   - 仅子进程计算或写文件、子进程更替时清零计数。新输出重置静默计时，日志截断后仍生效。
   - 采样中断后不得沿用旧计数。持续无法采样时仅静默不触发终止，仍可取消，到硬上限触发 `timed_out`。硬上限和停滞条件同时满足时优先判为 `timed_out`。
   - 模拟持续输出但死循环脚本 → 到达本次生效的 `timeout` 自动杀整组并记为 `timed_out`。
   - 模拟子进程再拉起孙进程 → `cancel` 后整组均被回收，无孤儿进程。
   - 模拟宿主重启时库中遗留 `running` 且 PID 不存在 → 启动对账标记 `interrupted` 并补投完成事件。
3. **前端组件集成测试（`apps/ui`）**
   - 右上角入口在 0 / 1 / ≥2 个任务时的显隐、折叠与展开。
   - 点击「停止」弹出统一 `ConfirmDialog`，取消时不发起请求，确认后进入终态并弹出提示。
   - 就地展开合并输出、截断标识与异常终态提示展示。
4. **关键路径回归**
   - `shell(background: true)` 确认门未放行时不得拉起进程。
   - 等待期间可发送新消息并收到回复，任务结束后由原会话消费一次回执。

---

## 9. 分期落地计划

- **第一期（核心可用 + 死任务退出）**
  - `agent_background_tasks` 表迁移与 Core 存储端口。
  - `shell(background: true)` + `background_task(list/status/logs/cancel)`。
  - 非交互 stdin、Stall Watchdog、Hard Cap、进程组回收、重启对账、`agent_inbox` 唤醒。
  - Core 统一执行静默与活跃度判定。桌面端和 Web Host 接入进程组 CPU、I/O 和子进程采样，完成采样受限及双端一致性回归后验收。
- **第二期（GuguChat 前端完整体验）**
  - 右上角活跃任务列表。
  - 原工具行显示持久化结果。
  - 行内输出 + `ConfirmDialog` 停止确认 + i18n（zh-CN / en / ja）。
- **第三期（可选增强）**
  - 基于输出正则的简单阶段进度提示（如构建百分比/步骤名）。

## 10. 实现和验收记录

- `0085_background_shell` 创建任务表。后续并发唯一约束在独立迁移 `0086_background_slots` 中添加，并刷新 SQLite 和 PostgreSQL 表定义指纹。已应用的迁移须保持校验和稳定。存量活动行也占用限额。
- 任务状态与回执原子提交。每 30 秒续心跳，超过 90 秒未续约的孤立任务按中断处理。完成日志采用随任务加密存储的方案，限制原始输出大小，删除会话时回收任务记录。进程意外丢失时未提交的内存输出无法恢复。
- 右上角入口与原工具行共享会话状态。按实际输出识别百分比。未输出进度时只显示状态与耗时。
- 已验证三任务并行、超限拒绝、单独取消、日志读取、过期心跳对账、收件箱隔离、桌面旧库迁移和 Linux 隔离执行。模型调用验证使用合成命令。静默策略采用受控时钟验证。
- 与目标的差异包括 Linux 原生系统服务提供 5 秒退出宽限，其他执行后端沿用各自的受控终止机制。尚未统一验证各后端的宽限时长。跨宿主进程转发取消不在当前单进程任务管理器的能力内。
- `0087_shell_background_waits` 通过任务主键登记显式等待，随任务级联清理。等待登记与前台终态同事务提交，覆盖完成先于登记的竞态。
- 桌面用真实模型生成受约束的工具调用，验证启动后台命令、查询时间、登记等待、期间继续对话及回执续跑。Linux Web Host 在隔离环境重放模型生成的调用并调整命令时长，验证释放前台时进程仍在运行，完成后自动查询任务并消费回执。最终回复使用合成数据。
