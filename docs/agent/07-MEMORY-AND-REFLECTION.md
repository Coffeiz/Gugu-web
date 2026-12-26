# 记忆与反思

[目录](00-INDEX.md) · [English](en/07-MEMORY-AND-REFLECTION.md)

| 数据 | 用途 | 维护入口 |
| --- | --- | --- |
| 会话历史和摘要 | 恢复当前对话、控制上下文长度 | [run/](../../packages/core/src/agent/run/) 与 [context/](../../packages/core/src/agent/context/) |
| 记忆 | 在授权范围内保留偏好和有用事实 | [memory/](../../packages/core/src/agent/memory/) |
| 知识 | 保存可追溯的文档及元数据 | [knowledge/](../../packages/core/src/agent/knowledge/) |
| 检索投影 | 按请求选择相关片段 | [rag/](../../packages/core/src/agent/rag/README.md) |

## 明确记住与后台反思

```mermaid
flowchart TD
  A["用户明确要求"] --> B["remember"] --> C["作用域与目标校验"] --> D["记忆记录"]
  E["符合条件的历史"] --> F["反思场景"] --> G["校验并应用编辑"] --> D["记忆记录"]
  D["记忆记录"] --> H["后续检索"]
```

[记忆工具](../../packages/core/src/agent/tools/memory/index.ts)按身份生成参数。已验证的主人在群内说“记住本群规范”，省略 `scope` 时写当前群 `profile`。明确要求记进个人记忆才选择 `private_memory`。`pattern` 仅用于个人记忆。主会话与主人私聊直接使用个人范围，无需传入 `scope`。

[编辑规则](../../packages/core/src/agent/memory/remember.ts)处理匹配、增加和删除。排查时先看写入目标和变更数量，再核对下一轮查询范围。检索可用的 `all_my_groups` 不能用作批量写入目标。

## 反思的输入和提交

宿主按范围和进度选取候选记录。共享[反思场景](../../packages/core/src/agent/scenes/reflection/)与 `memory/reflection.ts` 负责构造输入、调用模型和处理结果。持久存储、进度、调度与失败处理由相应宿主接入。

- 主人私聊、群上下文和成员资料有独立的作用域。群内身份、引用、转发及模型生成的内容不能自行改变授权主体。
- Web 侧可从 [Agent 记忆模块](../../apps/web-host/src/modules/agent/memory/)与 [IM 记忆任务](../../apps/web-host/src/modules/im/gateway/memory/)检查候选区间、游标、排队和提交状态。桌面侧结合账户目录与 SQLite 检查本机记录。
- 已准备、已写入、已更新游标和已在后续会话中检索到是不同阶段。排查重试时分别核对，避免同一批材料被重复写入。
- 查看和删除记忆使用宿主已开放的 [`/memory`、`/forget`](COMMANDS.md)。清空会话历史和删除长期记忆是不同操作。

## 快照与闲置期限

**反思决定什么时候提取记忆，会话快照决定什么时候重新加载稳定上下文。** 两者独立计时。到期不会删除聊天记录或长期记忆。

| 对象 | 默认条件 | 到达边界时发生什么 |
| --- | --- | --- |
| [会话上下文快照](../../packages/core/src/agent/context/prepare.ts) | 闲置 30 分钟，每次命中续期 | 下次准备上下文时重建。到期时刻本身已不可命中。 |
| [私聊反思窗口](../../packages/core/src/agent/memory/reflection/window.ts) | 闲置 180 秒 | 待处理区间可以被调度。实际写入还需等待认领、提取和提交。 |
| [Web Host 群聊反思](../../apps/web-host/src/modules/im/gateway/memory/triggers.ts) | 主动参与后闲置 180 秒，另有被动计数路径 | 符合条件的被动群消息累计 50 条可触发窗口。此计数不适用于普通私聊。 |
| [RAG 记忆缓存](../../packages/core/src/agent/rag/memory-loader.ts) | 进程内滑动 30 分钟，最多 256 项 | 命中续期，过期时重新加载。范围版本和删除标记参与缓存键，变更后无需等待旧项到期。 |

### 会话快照如何复用

快照保存系统提示词、会话信息、上下文片段、时区、IM 信息、记忆摘要哈希和历史基线等。复用前核对归属、结构版本、期限，以及本次提供的语言、访问范围哈希和工作区绑定。命中时将到期时间推到当前时间加 TTL。仅业务数据版本增长不会强制重建。显式失效会推进 `contextEpoch` 并将期限设为当前时间。

因此，反思已写入新偏好时，旧会话的固定前缀仍可能沿用上次内容。排查时分别看记忆文件版本、本轮动态召回和快照是否命中。快照复用也不保证模型服务端缓存命中。

### 反思如何冻结证据并安全提交

```mermaid
flowchart TD
  A[已完成的有效回合] --> B[登记待反思区间]
  B -->|闲置到期| C[冻结待处理证据]
  B -->|压缩覆盖| D[领取连续前缀]
  D --> C
  C --> E[读取记忆内容和版本]
  E --> F[提取候选变更]
  F --> G{版本仍一致吗}
  G -->|是| H[提交并推进完成水位]
  G -->|否| I[拒绝旧结果并重新核对]
```

1. **筛选回合。** 共享规则跳过没有使用工具的简单应答，例如“好的”。使用了工具的回合即使文字很短也符合该项筛选。
2. **冻结范围。** [Web 私聊账本](../../apps/web-host/src/modules/agent/memory/reflection/intervals.ts)用 `observed_through` 标记已观察位置，`completed_through` 标记已处理位置。已有 `frozen` 批次优先，新到消息留在 `pending`。压缩只能领取从队首开始、每条消息都被摘要覆盖的连续回合。摘要本身不能代替记忆变更。
3. **核对写入版本。** [Web 写入器](../../apps/web-host/src/modules/agent/memory/reflection/write.ts)重新计算版本，过期返回 `stale`。[桌面反思](../../apps/desktop/src/main/modules/agent/memory/reflection.ts)在提交时重读记忆版本。若期间用户修改了偏好，旧模型结果不能直接覆盖新记录。

### 时间线示例

假设 10:00 和 10:02 各完成一个有效私聊回合，第二次同时命中会话快照，之后没有新输入、压缩或显式失效。

- 10:05，距最后一次活动满 180 秒，反思窗口到期。此时不能断言模型已经完成提取。
- 10:32，第二次命中后满 30 分钟。此刻再请求会重建会话快照。若 10:20 曾再次命中，期限就会延至 10:50。
- 若队首依次是 A、B、C，压缩只完整覆盖 A 和 C，能领取的只有 A。跳过 B 会错误推进完成水位。

## 两条记忆何时合并

[显式记忆编辑](../../packages/core/src/agent/memory/remember.ts)先在选定范围内移除指定内容，再用以下规则寻找第一条相似记录。

1. 转小写并仅保留字母和数字。空串不匹配，归一后相等直接匹配。
2. 较短文本至少有 6 个字符且完整出现在较长文本中，视为匹配。
3. 否则将连续两个字符组成的片段去重成集合 A、B。当 `交集大小 ÷ 并集大小 ≥ 0.70` 时匹配。

例如“周五发送周报”和“每周五发送周报”满足第二条。匹配后保留更长的表述，画像更新类型与时间。行为模式的直接观察初值为 0.9，推断初值为 0.6，每次匹配增加 0.1，最高 0.97。它衡量模式的积累程度，与检索排序使用的置信度分开计算。

`/forget` 要求归一后至少两个字符，还允许在已有记录中直接查找删除关键词。短关键词可能匹配多条记录。

## 本地存储和可选同步

桌面端通过[记忆文件](../../packages/core/src/agent/memory/desktop-files.ts)管理个人画像、习惯、日记和摘要。当前账号的 SQLite 保存会话和检索数据。切换模型不会迁移这些记录。切换账号时重新选择存储范围。

[记忆同步](../../apps/desktop/src/main/modules/auth/memory-sync.ts)独立于项目同步，默认关闭，启用后会处理个人记忆、对话与摘要。关闭只停止后续交换。即使未同步，远程模型处理请求时仍可能接收选中的片段。见[隐私政策](../legal/zh/privacy.md)。

## 回归重点

用合成账号测试跨用户隔离、主人和成员的读取范围、删除后检索、并发任务、失败重试以及提交结果未知时的恢复。普通日志仅保留安全事件和指纹。

## 源码入口

区分显式编辑、反思和本机文件落盘。

[`memory/remember.ts`](../../packages/core/src/agent/memory/remember.ts) → [`memory/reflection.ts`](../../packages/core/src/agent/memory/reflection.ts) → [`memory/desktop-files.ts`](../../packages/core/src/agent/memory/desktop-files.ts)
