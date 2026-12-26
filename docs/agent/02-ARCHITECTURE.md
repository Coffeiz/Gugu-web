# Agent 的宿主与共享层

[目录](00-INDEX.md) · [English](en/02-ARCHITECTURE.md)

同一条消息从网页或桌面发出时，宿主负责核验身份和保存数据，Core 负责组织模型与工具调用。沿这条边界可以定位两端行为差异。

## 会话与执行的命名

一个 `Session` 保存消息（`Message`）、置顶记录和待发送队列，可以先后发起多个 `Run`。同一 Run 可以经过多轮模型交互（`Turn`）、工具调用和用户确认（`Interaction`）。断线后重新订阅事件流（`Stream`）不会创建新会话。模型上下文（`Context`）可以压缩，持久化历史（`History`）仍按会话读取。

| 定位目标 | 共享实现 |
| --- | --- |
| 当前会话、列表与切换 | [useChatSession](../../apps/ui/src/shared/components/common/gugu-chat/sessions/useChatSession.ts) 编排状态，[useChatSessions](../../apps/ui/src/shared/components/common/gugu-chat/sessions/useChatSessions.ts) 管理列表与切换 |
| 发送、停止、恢复与事件消费 | [run](../../apps/ui/src/shared/components/common/gugu-chat/run/useChatStream.ts) 消费 Run 事件，消息展示与用户操作归入 [messages](../../apps/ui/src/shared/components/common/gugu-chat/messages/) |
| 会话目录与跨会话投递 | [SessionDirectoryPort](../../packages/core/src/agent/tools/sessions/directory.ts) 对应 session_list、session_read、session_send |
| 历史消息与搜索 | [SessionSearchPort](../../packages/core/src/agent/tools/sessions/index.ts) 对应 session_search；[检索适配器](../../packages/core/src/agent/rag/adapters/sessions.ts) 生成索引文档 |

IM 的 [ImConversationScope](../../packages/gateway/src/ir/inbound.ts) 表示平台私聊或群聊，宿主通过绑定定位内部 Session。[迁移 0080](../prds/completed/%5B已完成%5DPRD-AGENT-10-会话命名与存储迁移.md) 统一会话表与消息序号。消息按 `agent_messages.message_seq` 排序，在 Core 中映射为 `messageSeq`。检索来源 `conversation` 和导出格式保持稳定。

## 一条请求经过哪些边界

```mermaid
flowchart TD
  W[浏览器] --> H[Web Host]
  D[桌面渲染进程] --> E[桌面主进程与本地宿主]
  G[IM 适配器] --> H
  G --> E
  H --> R[Core Chat Service 与 Runtime]
  E --> R
  R --> S[场景与上下文准备]
  S --> L[Canonical Runner]
  L --> P[模型适配器]
  L --> T[受授权的工具端口]
  L --> C[检查点与事件存储端口]
  C --> A[Web PostgreSQL]
  C --> B[Desktop SQLite]
```

图中的两个存储实现由宿主二选一。Web 的队列唤醒、桌面的本地扫描和客户端的事件订阅分别解决何时执行、何时恢复和何时显示的问题。追踪一次运行时，先用账号、会话和 Run 定位检查点，再按事件序号对照客户端。

## 依赖方向

| 层 | 实现与职责 |
| --- | --- |
| [Web Host](../../apps/web-host/src/) | Fastify 路由、会话认证、PostgreSQL 事务、Redis 协调和服务启停。`modules/agent/` 连接聊天用例，`modules/im/` 连接网关。 |
| [Desktop](../../apps/desktop/src/main/) | Electron 主进程与本地 Core 宿主负责可信账号、SQLite、本机文件和平台权限。渲染层通过受限接口调用。 |
| [Core](../../packages/core/src/agent/) | `runtime.ts` 装配运行依赖，`chat-service.ts` 编排聊天，`runner.ts` 准备本轮执行，`runner/loop.ts` 推进模型循环，`run/` 管理事件、租约、检查点与恢复。 |
| [Gateway](../../packages/gateway/) | 适配平台消息与投递，结合宿主核验过的身份和 [IM 场景](../../packages/core/src/agent/scenes/) 参与运行。 |

## 例子：同一项目在两端都可见，文件却打不开

先比对项目归属和当前账号，再按宿主解析工作区。桌面读取本机获准目录，Web Host 读取实例可访问的目录。项目记录同步后，服务器仍可能没有对应文件。先验证文件在目标宿主上存在，再查授权和工具端口，避免将本机绝对路径传给服务端作为授权依据。

## 改动放在哪里

- 两端都要遵守的参数校验、工具可见性和运行状态转换在 Core 实现。平台专属 I/O 留在宿主，公共 UI 通过共享契约消费结果。
- 跨端数据库变更遵循[迁移规范](../../packages/database/README.md)。先确定共享编号和验证条件，再分别实现 PostgreSQL 和 SQLite 步骤。
- 新场景从[场景说明](../../packages/core/src/agent/scenes/README.md)开始。场景可以缩小本轮可用范围，不能从模型文本、渠道昵称或客户端提交的 owner ID 提升权限。
- 可选观测通过 `AgentObservationPort` 发出。Collector 不可用时仍需完成运行和投递。

参见[仓库架构](../architecture/README.md)、[存储](../backend/storage.md)。

## 跨会话投递的事务边界

[共享工具](../../packages/core/src/agent/tools/sessions/directory.ts)校验输入，[会话读取器](../../packages/core/src/agent/sessions/session-tools.ts)限定归属。Web 在[同一事务](../../apps/web-host/src/modules/agent/tools/session-delivery.ts)写入消息、登记运行、入队并保存回执，提交后通知。桌面先[落库](../../apps/desktop/src/main/modules/agent/sessions/session-delivery.ts)，再由[本地调度](../../apps/desktop/src/main/modules/agent/run/session-runs.ts)检查目标空闲状态并启动运行。恢复时先检查回执和目标运行。

## 源码入口

核对聊天用例与宿主注入的端口。

[`chat-service.ts`](../../packages/core/src/agent/chat-service.ts) → [`runtime.ts`](../../packages/core/src/agent/runtime.ts) → [`run/tool-ports.ts`](../../packages/core/src/agent/run/tool-ports.ts)

## 从入口追踪运行与维护

| 入口 | 可信身份和提交点 | 结束与恢复 |
| --- | --- | --- |
| Web 普通聊天 | 已认证账号与租约，事务提交检查点和消息 | 调度器确认结算后触发维护，未结算交给租约恢复 |
| 桌面聊天 | 本机当前账号与 SQLite 准入记录 | 会话执行器结束后复核数据库，账号关闭等待在途任务 |
| 交互恢复 | 绑定运行的交互回执，事务校验并消费一次 | 继续已有检查点，未知写入保留待核对状态 |
| IM | 可信平台与机器人绑定，收件箱及发送回执 | 渠道维护负责引用链与重复投递保护 |
| 定时任务 | 任务所属账号与执行租约，提交执行记录 | 两端共用任务查询，投递由各自渠道确认 |
| 子 Agent | 父运行委托与子会话身份，提交子运行结果 | 父会话唤醒由持久状态驱动 |
| 跨会话投递 | 同一账号的目标会话，事务写入消息及待处理状态 | 按目标会话唤醒，不重复写入 |

[调度执行器](../../packages/core/src/agent/run/dispatch-worker.ts)通过端口接收执行与恢复能力。[历史维护](../../packages/core/src/agent/sessions/retention.ts)在事务内复核账号、来源、空闲、待处理消息和摘要窗口。维护异常不改变已提交的回答。补扫沿用相同规则。记忆提取与历史裁剪独立，检索共用[六类关系数据源](../../packages/core/src/agent/rag/host-sources.ts)，记忆和知识的存储由宿主注入。
