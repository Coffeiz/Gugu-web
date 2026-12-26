# @gugu/agent-adapter

> 迁移目标为 `@gugu/external-agents`。当前目录与发布入口尚未更名。[ARCH-8](../../docs/prds/PRD-ARCH-8-功能模块化与页面扩展架构.md) 定义整包交付与宿主装配规则。

首版计划在桌面「智能体」区域接入 Codex App Server 和 Antigravity CLI。外部智能体持有原生会话、工具与模型。内置咕咕的模型请求仍由 [Model Gateway](../model-gateway/README.md) 处理。

当前只有公共类型、消息与事件定义、ACP 协议和测试。两个运行驱动、宿主装配与页面均待实现。根入口导出公共类型，`@gugu/agent-adapter/acp` 提供协议定义。详见 [AGENT-11](../../docs/prds/PRD-AGENT-11-Agent解耦与桌面智能体接入.md)。

## 目标架构

```mermaid
flowchart TD
    User["用户从桌面智能体页面发送消息"] --> Host["桌面宿主校验身份和工作区"]
    Host --> Store[("本机映射与投递记录")]
    Host --> Driver{"选择驱动"}
    Driver --> Codex["Codex App Server"]
    Driver --> Agy["Antigravity 专用适配"]
    Agy --> ACP["ACP 客户端"]
    Codex --> Events["统一运行事件"]
    ACP --> Events
    Events --> Host
```

- 桌面宿主注入身份、受控存储、进程和授权端口。模块服务管理会话映射、投递和恢复，驱动处理原生协议。
- 目标包由 `src/manifest.ts` 声明。现有契约迁入 `src/shared/`，ACP、Codex 和 Antigravity 驱动归入 `src/server/drivers/`。页面、状态和翻译由 `src/ui/` 同包交付。
- 通过 `./manifest`、`./contracts`、`./ui`、`./server` 分别导出。桌面一次选入，Web Host 不加载该功能。Claude 仅为预留。
- 每次发送先记录投递 ID。同一原生会话串行处理。连接中断先核对原生状态，结果未知时禁止自动重发。
- 两个驱动分别验证创建、发送、审批、取消和重启恢复。已有会话发现与历史读取按能力开放。跨智能体转交必须由用户选择并确认内容。

## 参考

- [Codex App Server](https://learn.chatgpt.com/docs/app-server)
- [Claude Agent SDK 会话浏览器](https://platform.claude.com/cookbook/claude-agent-sdk-05-building-a-session-browser)
- [Agent Client Protocol](https://agentclientprotocol.com/)
- [T3 Code 编排设计](https://github.com/pingdotgg/t3code/blob/main/docs/orchestration-v2/README.md)
- [HAPI 架构](https://github.com/tiann/hapi/blob/main/docs/guide/how-it-works.md)
