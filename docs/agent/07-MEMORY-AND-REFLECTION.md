# 记忆与反思

[目录](00-INDEX.md) · [English](en/07-MEMORY-AND-REFLECTION.md)

| 数据 | 用途 | 维护入口 |
| --- | --- | --- |
| 会话历史和摘要 | 恢复当前对话、控制上下文长度 | [run/](../../packages/core/src/agent/run/) 与 [context/](../../packages/core/src/agent/context/) |
| 记忆 | 在授权范围内保留偏好和有用事实 | [memory/](../../packages/core/src/agent/memory/) |
| 知识 | 保存可追溯的文档及元数据 | [knowledge/](../../packages/core/src/agent/knowledge/) |
| 检索投影 | 按请求选择相关片段 | [rag/](../../packages/core/src/agent/rag/README.md) |

## 反思的输入和提交

宿主按范围和进度选取候选记录。共享[反思场景](../../packages/core/src/agent/scenes/reflection/)与 `memory/reflection.ts` 负责构造输入、调用模型和处理结果。持久存储、进度、调度与失败处理由相应宿主接入。

- 主人私聊、群上下文和成员资料有独立的作用域。群内身份、引用、转发及模型生成的内容不能自行改变授权主体。
- Web 侧可从 [Agent 记忆模块](../../apps/web-host/src/modules/agent/memory/)与 [IM 记忆任务](../../apps/web-host/src/modules/im/gateway/memory/)检查候选区间、游标、排队和提交状态。桌面侧结合账户目录与 SQLite 检查本机记录。
- 已准备、已写入、已更新游标和已在后续会话中检索到是不同阶段。排查重试时分别核对，避免同一批材料被重复写入。
- 查看和删除记忆使用宿主已开放的 [`/memory`、`/forget`](COMMANDS.md)。清空会话历史和删除长期记忆是不同操作。

## 回归重点

用合成账号测试跨用户隔离、主人和成员的读取范围、删除后检索、并发任务、失败重试以及提交结果未知时的恢复。普通日志仅保留安全事件和指纹。
