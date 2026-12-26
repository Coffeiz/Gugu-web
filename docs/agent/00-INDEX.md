# Agent 文档索引

[文档导航](../OVERVIEW.md) · [English](en/00-INDEX.md)

从[一次运行](03-AGENT-LOOP.md)了解请求如何执行。要给其他会话发消息，先查[跨会话工具](05-TOOLS-AND-SKILLS.md#跨会话工具)。要把子任务交给独立执行者，参阅[子 Agent](13-SUBAGENT.md)。

第一次阅读，按[一次请求](01-OVERVIEW.md) → [宿主边界](02-ARCHITECTURE.md) → [模型循环](03-AGENT-LOOP.md)建立全貌。想复算结果，可直接查看[预压缩阈值](04-CONTEXT-ENGINEERING.md)、[检索评分](06-RAG-AND-KNOWLEDGE.md)、[记忆合并](07-MEMORY-AND-REFLECTION.md)与[群聊准入](12-GROUP-AUTO-REPLY-ALGORITHM.md)。

## 阅读顺序

1. [01-OVERVIEW.md](./01-OVERVIEW.md)：系统定位、能力范围和主要组成。
2. [02-ARCHITECTURE.md](./02-ARCHITECTURE.md)：服务、模块、数据边界和依赖关系。
3. [03-AGENT-LOOP.md](./03-AGENT-LOOP.md)：消息进入 Agent 后的完整执行链路。
4. [04-CONTEXT-ENGINEERING.md](./04-CONTEXT-ENGINEERING.md)：上下文分层、组装、压缩和缓存前缀。
5. [05-TOOLS-AND-SKILLS.md](./05-TOOLS-AND-SKILLS.md)：工具、Skill、能力索引、Schema 和执行边界。
6. [06-RAG-AND-KNOWLEDGE.md](./06-RAG-AND-KNOWLEDGE.md)：RAG、Knowledge、索引、scope 和上下文注入。
7. [07-MEMORY-AND-REFLECTION.md](./07-MEMORY-AND-REFLECTION.md)：Memory、Knowledge 生命周期、反思触发和长期信息维护。
8. [08-CHANNELS.md](./08-CHANNELS.md)：Web、桌面、QQ、微信、飞书和 Telegram 接入、身份、会话和出站协议。
9. [09-MESSAGE-PROTOCOL.md](./09-MESSAGE-PROTOCOL.md)：流式事件、工具消息、交互、附件、引用和 canonical history。
10. [10-RELIABILITY.md](./10-RELIABILITY.md)：重试、取消、压缩失败、并发、关闭和恢复。
11. [11-LOOPSCOPE.md](./11-LOOPSCOPE.md)：开发观测、Context Provenance、Prefix Diff 和 cache 排障。
12. [12-GROUP-AUTO-REPLY-ALGORITHM.md](./12-GROUP-AUTO-REPLY-ALGORITHM.md)：群聊自动回复的注意力准入、延迟 ASK 与 Run 内静默选择总流程。
13. [13-SUBAGENT.md](13-SUBAGENT.md) — 子任务委派、权限、等待与报告保留。

## 参考文档

- [COMMANDS.md](./COMMANDS.md)：统一斜杠命令、会话控制和目标命令。

## 领域文档

- 画布、文件、Shell 沙盒和定时任务：见 [Core 工具](../../packages/core/src/agent/tools/README.md)、[沙箱](../../packages/sandbox/) 及对应测试。
- Mermaid 跨端渲染：见[统一 Mermaid 渲染与跨端 PNG 输出](../prds/completed/%5B已完成%5DPRD-MERMAID-1-统一Mermaid渲染与跨端PNG输出.md)。

## 运维文档

部署、服务状态、性能测试和故障排查：见 [Web Host 启动说明](../../apps/web-host/README.md)、[部署说明](../ops/deploy.md)和[测试指南](../testing/README.md)。

## 决策与历史

[架构决策](../adr/)记录取舍，[需求与验收](../prds/)记录范围与实施进度。旧版 Agent 方案保存在 [历史目录](_archive/)。

## 按问题查实现

| 现象 | 先查 | 再查 |
| --- | --- | --- |
| 一直显示执行中 | [循环阶段和等待对象](03-AGENT-LOOP.md) | [租约和恢复](10-RELIABILITY.md) |
| 模型遗漏资料 | [检索命中](06-RAG-AND-KNOWLEDGE.md) | [请求预算](04-CONTEXT-ENGINEERING.md)与[实际请求](11-LOOPSCOPE.md) |
| 页面有回复，群里没有 | [渠道回执](08-CHANNELS.md) | [群聊静默条件](12-GROUP-AUTO-REPLY-ALGORITHM.md) |
| 切换会话后重复显示 | [事件游标](09-MESSAGE-PROTOCOL.md) | [工具调用与业务回执](05-TOOLS-AND-SKILLS.md) |
