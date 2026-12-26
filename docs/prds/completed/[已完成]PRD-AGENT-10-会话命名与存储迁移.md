# Agent 会话命名与存储迁移 PRD

> 状态：✅ 已完成
> 创建：2026-12-21
> 最近更新：2026-12-21
> 所属层：共享 UI、Core、Database、Sync、Desktop、Web Host
> 关联文档：[会话架构](../../agent/02-ARCHITECTURE.md) · [跨会话投递](%5B已完成%5DPRD-AGENT-9-跨会话读取与消息发送.md) · [数据库](../../../packages/database/README.md)

## 1. 背景与目标

同一个聊天会话原本在界面、工具和数据库中分别叫 conversation 或 session。两个读取工具在角色、分页、可见消息范围上还有差别。目标是从会话切换到工具执行和持久化都能沿同一个 Session ID 查到消息，且升级前后账号边界、消息顺序和投递回执保持一致。

## 2. 现状与边界

Session 是持久会话，Run 是一次执行，Message 是一条消息。一次断线重连只恢复 Stream。消息的物理序号、历史锚点和压缩基线是三个不同概念。

平台的 ImConversationScope 仍代表外部群聊或私聊。RAG 的 `source_type=conversation`、既有索引标识、墓碑及导出包记录类型是独立数据协议。它们不随 SQL 表名变动，无需重建向量库。第三方 API 字段保持原样。

## 3. 方案设计

### 3.1 工具契约

| 用途 | 唯一公开入口 | 调用规则 |
| --- | --- | --- |
| 最近会话 | session_list | 可筛选来源与运行状态，按更新时间倒序 |
| 跨会话检索 | session_search | 替代 search_conversations，query、keyword、queries 三选一，支持 AND / OR，命中复核归属 |
| 读消息 | session_read | 合并 read_conversation，按 session_id 读最近消息、分页、搜索或定位。默认 20 条，上限 50 条 |
| 投递 | session_send | 按原目标权限和工具调用回执幂等投递 |

不注册旧工具，不在运行时自动改写调用。历史时间线只在展示时映射旧名。手写白名单和工具文案覆盖要改用新名，旧授权不能自动扩大。主人私聊和群聊沿用共享工具权限，普通群成员不能通过指定 owner 或调用嵌套工具获取私有会话。绑定网页会话仍限已验证主人私聊。

### 3.2 一次性数据库变更

[0080_agent_sessions](../../../packages/database/src/migrations/0080_agent_sessions.ts) 在同一事务内原位改名。空库和旧库使用同一迁移目录。不复制消息，不建兼容视图，不双写。

| 旧标识 | 新标识 |
| --- | --- |
| conversation_sessions | agent_sessions |
| conversation_messages | agent_messages |
| conversation_batches | agent_message_batches |
| conversation_pending_queues | agent_pending_queues |
| conversation_pins | agent_session_pins |
| conversation_unpin_receipts | agent_unpin_receipts |
| conversation_session_send_receipts | agent_session_send_receipts |
| agent_subagent_conversations | agent_subagent_bindings |
| conversation_seq / conversationSeq | message_seq / messageSeq |

子 Agent 绑定记录与运行记录 agent_subagent_sessions 继续分表。PostgreSQL 同步改名三条自增序列。外键、索引与触发器由数据库跟随表和列重定向，保留原有约束与索引标识。旧迁移 SQL 和校验和不变。迁移前先核对结构，迁移后刷新受影响的结构指纹，后续启动仍验证结构漂移。

## 4. 实施记录

| 阶段 | 已完成范围 | 主要入口 |
| --- | --- | --- |
| P0 | 梳理内部会话、外部聊天、运行与消息术语，划分保留协议 | 会话架构、开发规范 |
| P1 | 当前会话与列表归入 sessions，切换、发送恢复和消息交互分开 | GuguChat 的 sessions、run、messages |
| P2 | 共享会话查询、目录、搜索、置顶与工具端口归入 sessions | Core 的 agent/sessions、agent/tools/sessions |
| P3 | 整理检索来源、全局搜索与宿主装配，保持检索协议 | Core 的 agent/rag、search，两个宿主的 Agent 入口 |
| P4 | 同步共享前端调用、管理端、测试及中英文架构说明 | 共享 UI 与宿主消费者，P0–P4 见提交 15421de9d |
| P5 | 统一四个会话工具，更新注册、发现、鉴权、标签和调用测试 | [工具契约](../../../packages/core/src/agent/tools/sessions/README.md) |
| P6 | 统一两种数据库及运行、搜索、IM、附件、同步、导入导出 SQL，补存量升级验证 | 共享 Database 0080、Core、Sync、宿主查询 |

## 5. 验收与发布

- 空库执行 apply 后 check 应通过，再次 apply 应返回 unchanged。
- 在有消息与置顶的 0079 库升级，检查 ID、序号、正文、外键、级联和自增连续性。冲突时事务回滚，修复冲突后可重新执行。
- 验证旧工具不再被发现、跨账号读取拒绝、空关键词不能列出历史、工具结果能进入下一轮，验证 IM 主人与成员隔离。
- 停止旧进程和写入，备份数据库并验证备份可恢复。先检查迁移计划，使用宿主正式迁移入口应用一次，再检查账本。桌面端已有库沿用独占升级及备份流程。
- 新进程启动后在目标环境验证打开旧会话、发送、搜索、置顶、同步和附件。禁止新旧进程混跑。失败时停止写入，恢复升级前备份和配套程序，禁止手工删除账本或清空数据库。

## 6. 隔离环境验证记录

- SQLite 与 PostgreSQL 均验证了从 0079 升级的路径，覆盖消息、置顶关联和序号保留。共享迁移入口验证了空库初始化、账本检查和重复执行。
- Core 会话、交互与权限定向回归 184 项通过，桌面 Agent 运行测试 35 项通过。IM 集成测试 61 项通过，依赖 Redis 的 2 项未执行。
- Web Host 开发环境已完成备份、0080 升级和账本复查。已验证跨会话检索和双向投递。其他环境按第 5 节独立部署。
