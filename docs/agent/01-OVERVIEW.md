# 咕咕 Agent 概览

[目录](00-INDEX.md) · [English](en/01-OVERVIEW.md)

用户可以在 Web、桌面和已绑定的即时通信渠道发起任务。定时任务也可以创建一次运行（Run）。宿主先确认发起人、会话与工作区，再把本轮允许使用的模型、数据和工具交给共享的 [Agent Runtime](../../packages/core/src/agent/README.md)。

## 从消息到工作成果

```mermaid
flowchart TD
  A[用户提出任务] --> B[确定账号与工作区]
  B --> C[准备资料和工具]
  C --> D{还需要操作吗}
  D -->|需要| E[检查权限并执行]
  E --> F[把结果交给模型]
  F --> D
  D -->|完成| G[返回答复和对象引用]
```

核对成果时，从回复中的引用打开原记录。例如用户要求生成笔记时，检查笔记是否存在、内容是否对应本次任务。

## 一次请求会经过什么

以“查找本周的项目进展，整理成笔记”为例。

1. 宿主核验当前用户与会话的关系，登记消息和 Run。重复发送同一客户端消息时，准入回执用于识别重放。
2. Core 根据当前场景、可访问的业务来源和运行预算构造上下文。工具发现只列出本轮可用的能力。
3. 模型可查询项目、请求工具完整参数并调用笔记工具。执行器在写入前校验实际参数、权限和确认状态。需要补充信息时暂停，收到有效回答后再继续。
4. 宿主保存运行事件，把进度和结果交给客户端或 IM 网关。重新连接时从已提交的记录恢复显示。

## 按问题选择入口

| 现象 | 先查哪里 |
| --- | --- |
| Web 与桌面的行为不同 | [宿主和共享层边界](02-ARCHITECTURE.md) |
| 模型没有看到工具或技能 | [本轮声明与加载](05-TOOLS-AND-SKILLS.md) |
| 提问后一直显示等待 | [交互与历史](09-MESSAGE-PROTOCOL.md) |
| 群里收到消息却没回复 | [渠道](08-CHANNELS.md)与[注意力准入](12-GROUP-AUTO-REPLY-ALGORITHM.md) |
| 中断后能否重做 | [故障与恢复](10-RELIABILITY.md) |

启动和配置见 [Web Host](../../apps/web-host/README.md) 与 [Desktop](../../apps/desktop/README.md)。诊断时先用合成数据复现，普通日志只记录允许公开的状态和指纹。

## 工作区、模型与记忆

宿主决定本轮可用的文件和操作，模型提出工具调用。更换模型后，同一工作区仍可读取已经保存的历史与记忆。实际进入请求的内容取决于当前授权、检索结果和模型预算。详见[上下文](04-CONTEXT-ENGINEERING.md)与[记忆](07-MEMORY-AND-REFLECTION.md)。

## 在当前会话之外工作

| 目的 | 机制 | 结果在哪里 |
| --- | --- | --- |
| 找到另一段对话中的原话 | `session_list` 定位，再用 `session_read` 按消息锚点读取 | 来源 Run 获得可见消息，不启动目标 Run |
| 把新任务交给已有会话 | `session_send` 投递带来源的消息 | 目标会话独立处理，来源获得投递回执 |
| 委派研究子任务 | [子 Agent 服务](../../packages/core/src/agent/subagent/service.ts)管理内部子会话 | 父运行通过[收件箱](../../packages/core/src/agent/subagent/inbox.ts)接收结果 |

委派时单独检查角色允许的工具、传入的资料和授权引用。子会话保留独立历史。详见[子 Agent 架构](13-SUBAGENT.md)。

## 源码入口

从任务入口追到可用能力。涉及委派时，继续看子任务如何创建。

[`runtime.ts`](../../packages/core/src/agent/runtime.ts) → [`chat-service.ts`](../../packages/core/src/agent/chat-service.ts) → [`subagent/service.ts`](../../packages/core/src/agent/subagent/service.ts)
