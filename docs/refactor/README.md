# 重构文档索引

## 当前开发入口

参见[仓库结构](../architecture/monorepo.md)、[共享 Core](../../packages/core/README.md)、[Web Host](../../apps/web-host/README.md)、[桌面](../../apps/desktop/README.md)和[测试说明](../testing/README.md)。

## Gugu 2.0 迁移档案

以下文档保留迁移过程中的决策、差异、待办及验收结果。原文中的目录、命令和进度对应各自版本。

| 文档 | 职责 |
| --- | --- |
| [架构说明](Gugu-2.0-架构说明.md) | 多端与 Electron 目标架构、目录职责、依赖边界和数据约束 |
| [多端连接与凭据设计](Gugu-2.0-多端连接与凭据设计.md) | 设备在线与会话、咕咕跨端对话、配置同步及 BYOK 授权 |
| [迁移任务清单](Gugu-2.0-迁移任务清单.md) | 阶段完成状态、执行顺序、验收证据与当时的待办 |
| [Node WebUI API 迁移清单](Gugu-2.0-Node-WebUI-API迁移清单.md) | 从 Python FastAPI 路由逐项追踪 Node method/path、回归位置和未迁移接口 |
| [Python → Node 依赖迁移矩阵](Gugu-2.0-Python-to-Node-Dependency-Migration.md) | 依赖盘点、候选库和逐项验收门槛；不单独维护整体完成状态 |
| [IM Gateway 迁移清单](Gugu-2.0-IM-Gateway迁移清单.md) | 四平台运行时、共享 IM/Agent 链路、消费者切换和分层验收 |
| [共享沙盒包](../../packages/sandbox/README.md) | Web Host 的 Bubblewrap 执行、桌面 MXC 边界、安装和测试 |
| [历史方案与验证记录](_archive/gugu-2.0/README.md) | 原多端/职责方案、Python 切片、Node 方案与桌面/MXC 实验，供追溯使用 |

详细行为对照见[测试对照清单](../testing/node-core-parity.md)。这些记录只能说明对应提交的验证范围。当前实现的验收以共享包、Web Host 和桌面宿主的实际测试为准。

## 其他重构文档

已交付专题保留历史结论，未实施的提案以对应文档的状态为准。新任务开始前，先核对现行设计和真实调用方。
