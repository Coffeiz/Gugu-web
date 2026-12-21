# 上下文组装与压缩

[目录](00-INDEX.md) · [English](en/04-CONTEXT-ENGINEERING.md)

[Core 上下文目录](../../packages/core/src/agent/context/)负责把宿主已授权的数据转换为有序的模型输入。检查“为什么这次没看到某条信息”时，区分来源是否可读、片段是否入选、适配器最后发送了什么。

## 请求构建与两种压缩时机

```mermaid
flowchart TD
  A["授权来源"] --> B["片段计划"] --> C["上下文预算"] --> D["模型请求"]
  E["历史与工具配对"] --> C["上下文预算"]
  C["上下文预算"] --> F["使用量触发预压缩"] --> H["重新组装"]
  D["模型请求"] --> G["超长拒绝后恢复"] --> H["重新组装"]
  H["重新组装"] --> C["上下文预算"]
```

[压缩运行时](../../packages/core/src/agent/context/compaction-runtime.ts)按需创建摘要能力。在 `idle` 阶段达到使用量阈值时，检查 `usage_threshold` 事件。模型拒绝超长请求时，检查 `provider_overflow` 和重试状态。两条路径都要核对 `applied`，仅出现开始事件无法说明历史已替换。

回归时准备一段较早的工具结果、一组近期调用与结果以及一条新输入。连续压缩两次，对比摘要、保留片段和最终请求。新输入应只出现一次，保留的工具结果应能找到对应调用。恢复交互时还要单独核对持久回执。

## 从来源到请求

| 阶段 | 应检查的内容 |
| --- | --- |
| 运行准备 | `prepare.ts`、场景和宿主端口决定可用来源、会话范围、模型能力、语言与工作区。工作区的 `AGENTS.md` 只对相关任务提供协作约定。 |
| 片段与历史 | `fragment-plan.ts`、`fragments.ts`、`history/` 和 `messages/` 组织系统规则、上下文片段、历史、工具调用与结果、当前消息和附件。检查角色及顺序，避免重复拼入当前消息。 |
| 能力和技能 | 工具目录由本轮授权投影；技能按需加载正文。已加载的技能和来源摘要参与运行快照。恢复时仍需确认权限。 |
| 编译和适配 | `assemble.ts`、`builder.ts` 组装上下文，Provider 适配器负责厂商实际请求格式。以本轮真实请求确认模型收到了哪些内容。 |

## 预压缩的触发条件

[预算判断](../../packages/core/src/agent/context/budget.ts)使用有效的输入用量和上下文窗口。设窗口为 W，本轮记录的 `contextInput` 为 U。当 `U ≥ 0.85 × W` 时达到预压缩阈值。用量未知时该判断返回否。模型拒绝超长输入的恢复另行处理。

[组装器](../../packages/core/src/agent/context/assemble.ts)还会检查最近失败的输入量。如果已记录失败点，输入量比失败时增长不足 8,000 tokens，返回 `retry_deferred`，避免每轮重复请求摘要。

例如窗口为 100,000 tokens，84,999 尚未触发，85,000 达到阈值。如果在 85,000 失败且失败标记仍在，92,999 仍会延后，到 93,000 才通过这两项检查。通过检查只表示允许尝试，最终是否替换历史要看 `applied`。

## 预算与压缩

预算受模型上下文窗口、预留空间和本轮内容影响。大附件、长工具结果、工具定义和历史都可能提前占用空间。只统计工具调用次数无法判断是否应当压缩。

- `budget.ts` 处理预算相关判断，`compaction.ts` 和 `compaction-runtime.ts` 负责压缩和摘要能力。手动 `/compact` 也可能触发整理。
- `run/history-compaction.ts` 和历史投影负责衔接摘要与保留的历史。检查摘要覆盖范围、最近消息和工具配对，防止重放已压缩内容或丢掉仍待处理的交互。
- 切换模型、权限或工作区会改变输入。优先核对稳定规则、工具顺序和快照，再检查新增片段。模型返回的 usage 与本地预算判断应分开解读。

## 缓存排查

在同一模型与相同配置下选两轮请求，用 [LoopScope](11-LOOPSCOPE.md) 比较有序输入的首个差异。先检查系统片段、工具声明和媒体块，再看历史压缩边界与动态尾部。没有 Provider 用量字段时保留缺失状态，不能据字符数推断缓存命中率。含会话正文的 trace 仅限受控开发环境。

## 本轮检索用哪段文字

[`currentRunQuery`](../../packages/core/src/agent/context/assemble.ts) 优先使用显式查询，包括空字符串。没有显式查询时，批量入站按顺序拼接有效正文，保留内容相同的独立消息，避免重复拼入单条入口。来自其他会话的消息带有任务资料标记，不能当成本人新表达的偏好。

## 源码入口

先找请求的实际输入，再核对预算和摘要调用。

[`context/assemble.ts`](../../packages/core/src/agent/context/assemble.ts) → [`context/budget.ts`](../../packages/core/src/agent/context/budget.ts) → [`context/compaction-runtime.ts`](../../packages/core/src/agent/context/compaction-runtime.ts)
