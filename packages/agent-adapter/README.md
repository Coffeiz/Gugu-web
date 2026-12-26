# @gugu/agent-adapter

外部 Agent 的适配层。咕咕通过统一的会话和消息接口连接 Codex App Server、Claude Agent SDK 及其他 ACP Agent。各 Agent 保留自己的执行循环、工具和原生会话。咕咕的 [Model Gateway](../model-gateway/README.md) 管理模型请求，外部 Agent 驱动管理会话操作和运行事件。

当前已提供公共契约、消息与事件 IR，以及从原 ACP 包迁入的协议定义和测试。三个驱动的运行时、Core 工具、持久化及宿主装配待实现。根入口导出公共类型，`@gugu/agent-adapter/acp` 导出 ACP 协议定义。Codex 和 Claude 在驱动可用后再开放各自的子入口。

## 架构

```mermaid
flowchart LR
    Caller["咕咕界面与 Agent 工具"] --> Core["Core 外部会话服务"]
    Core --> Store[("会话映射与投递记录")]
    Core --> Runner["宿主执行器"]
    Runner --> Codex["Codex App Server"]
    Runner --> Claude["Claude Agent SDK"]
    Runner --> ACP["通用 ACP Client"]
    Runner -->|"统一运行事件"| Core
```

| 层 | 职责 |
| --- | --- |
| 适配包 | 定义会话引用、驱动能力、历史消息和运行事件。将原生请求及事件转换为公共契约 |
| Core | 校验用户及工作区权限，维护咕咕侧会话 ID、映射与投递记录，暴露统一工具 |
| 宿主 | 按需加载驱动，管理进程生命周期、凭据和文件访问边界。首期使用本机执行器 |
| 外部 Agent | 执行任务，保存原生会话与历史，按自身能力提供读取、恢复、取消等操作 |

## 目录

```text
src/
├── index.ts            公共契约入口
├── contracts.ts        驱动接口、会话引用、分页与运行句柄
├── ir.ts               消息、内容块与运行事件
└── drivers/
    ├── codex/          App Server 驱动预留
    ├── claude/         Claude Agent SDK 驱动预留
    └── acp/            ACP 协议定义与未来通用驱动
tests/
└── acp/                JSON-RPC 协议分类测试
```

## 会话和消息

Core 将咕咕会话 ID 映射到执行节点、驱动实例和原生会话 ID，并记录用户及工作区归属。发现原生会话后，调用方可以显式关联。解除关联只删除咕咕侧映射。历史按需读取，分页游标由驱动解释。消息记录保留原生 ID，未归一化的内容可以按原始类型保留。

首期统一工具覆盖发现、关联、创建、列表、历史读取、发送、投递查询和解除关联。创建时可以带首条消息，适配开始运行后才返回会话 ID 的 Agent。恢复、取消、归档等能力按驱动提供。ACP 支持范围依据握手结果确定。

每次发送由 Core 记录独立的投递 ID，区分已提交、执行中、已完成、失败与结果未知。同一会话首期只允许一个进行中的任务。发送后连接中断时，先核对原生状态，避免重复投递。工具审批由宿主接入现有确认流程，文件和命令访问由实际执行环境限制。

## 第一阶段验收

1. 关联已有 Codex 会话，读取历史并发送消息。咕咕重启后仍能通过同一会话 ID 继续访问。
2. 读取 Codex 某一轮结果，附来源引用交给已有 Claude 会话评审，再读取评审结果。两个原生会话分别保留自己的历史。
3. 接入通用 ACP Agent 时，只有实际支持的操作可用。外部 Agent 反向调用咕咕工具、远程运行器和多 Agent 工作流后续独立实现。

## 参考

- [Codex App Server](https://learn.chatgpt.com/docs/app-server)
- [Claude Agent SDK 会话浏览器](https://platform.claude.com/cookbook/claude-agent-sdk-05-building-a-session-browser)
- [Agent Client Protocol](https://agentclientprotocol.com/)
- [T3 Code 编排设计](https://github.com/pingdotgg/t3code/blob/main/docs/orchestration-v2/README.md)
- [HAPI 架构](https://github.com/tiann/hapi/blob/main/docs/guide/how-it-works.md)
