# @gugu/loopscope

连接 Agent 运行时与独立的 LoopScope Collector。宿主从[包入口](src/index.ts)获取追踪开关、事件类型、发送器和只读客户端。Collector 的存储与查看流程见[观测专题](../../docs/agent/11-LOOPSCOPE.md)。

- [事件发送](src/trace.ts)由运行时接入。调试前确认开关、采集范围和数据保留边界。
- `createLoopScopeClient` 仅允许查询健康状态、会话、反思与事件。宿主注入传输层，负责校验目标和限制重定向。
- 常规日志使用 [@gugu/log](../log/README.md)。不要把开发追踪载荷复制到用户可见日志。

在仓库根目录运行 `corepack pnpm --filter @gugu/loopscope test`，脚本先构建再运行追踪测试。
