# Agent 的宿主与共享层

[目录](00-INDEX.md) · [English](en/02-ARCHITECTURE.md)

## 依赖方向

```text
apps/ui ── Web 请求 ── apps/web-host ───┐
        └─ 桌面桥 ── apps/desktop ─────┤
          IM / 定时触发 ── 宿主适配 ───┘
                                      ↓
                  @gugu/core/agent → 场景、上下文、模型循环、工具
                                      ↓ 通过注入的端口
                       身份、存储、文件、网络、事件投递
```

| 层 | 实现与职责 |
| --- | --- |
| [Web Host](../../apps/web-host/src/) | Fastify 路由、会话认证、PostgreSQL 事务、Redis 协调和服务启停。`modules/agent/` 连接聊天用例，`modules/im/` 连接网关。 |
| [Desktop](../../apps/desktop/src/main/) | Electron 主进程与本地 Core 宿主负责可信账号、SQLite、本机文件和平台权限。渲染层通过受限接口调用。 |
| [Core](../../packages/core/src/agent/) | `runtime.ts` 装配运行依赖，`chat-service.ts` 编排聊天，`runner.ts` 准备本轮执行，`core.ts` 推进模型循环，`run/` 管理事件、租约、检查点与恢复。 |
| [Gateway](../../packages/gateway/) | 适配平台消息与投递，结合宿主核验过的身份和 [IM 场景](../../packages/core/src/agent/scenes/) 参与运行。 |

## 改动放在哪里

- 两端都要遵守的参数校验、工具可见性和运行状态转换在 Core 实现。平台专属 I/O 留在宿主，公共 UI 通过共享契约消费结果。
- 跨端数据库变更遵循[迁移规范](../../packages/database/README.md)。先确定共享编号和验证条件，再分别实现 PostgreSQL 和 SQLite 步骤。
- 新场景从[场景说明](../../packages/core/src/agent/scenes/README.md)开始。场景可以缩小本轮可用范围，不能从模型文本、渠道昵称或客户端提交的 owner ID 提升权限。
- 可选观测通过 `AgentObservationPort` 发出。Collector 不可用时仍需完成运行和投递。

参见[仓库架构](../architecture/monorepo.md)、[存储](../backend/storage.md)。
