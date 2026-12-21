# @gugu/log

共享 Agent 运行日志、错误分类与文件读写。宿主向 [createAgentLog](src/event.ts) 注入常规日志、受限诊断和指纹处理能力。日志记录使用事件名及允许的字段，避免写入消息正文、附件名、凭据与原始请求。

| 入口 | 职责 |
| --- | --- |
| [事件](src/event.ts) | 运行身份、事件结构与日志分流 |
| [运行时](src/runtime.ts) | 宿主运行日志接口 |
| [文件写入](src/file/write.ts) 与 [读取](src/file/read.ts) | 日志文件持久化与查询 |

新增事件先检查[脱敏规则](src/redact.ts)。需要追踪模型上下文时，使用独立的 [LoopScope](../loopscope/README.md) 开发链路。运行 `corepack pnpm --filter @gugu/log typecheck` 检查类型。
