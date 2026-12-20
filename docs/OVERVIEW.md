# 咕咕文档导航

## 当前基线

咕咕使用 Node.js 26、TypeScript 和 pnpm 工作区。浏览器连接 Fastify Web Host，Electron 通过受信桥调用本机 Core。两端共享 Vue 工作台和领域包，分别使用 PostgreSQL 与 SQLite。项目以 [pnpm-workspace.yaml](../pnpm-workspace.yaml) 和各包的公开入口为准。

## 推荐阅读顺序

| 我想做的事 | 从这里开始 |
| --- | --- |
| 安装和运行 | [项目说明](../README_zh.md) · [English](../README.md) · [快速部署](quick-deploy.md) · [运维手册](ops/deploy.md) |
| 理解产品 | [产品概览](product/overview.md) · [主要使用路径](product/mvp.md) |
| 参与开发 | [工作区架构](architecture/monorepo.md) · [开发约定](../AGENTS.md) · [开发索引](development/README.md) |
| 修改 Web 服务 | [后端总览](backend/OVERVIEW.md) · [Web Host](../apps/web-host/README.md) · [账号与 API](architecture/account-api.md) |
| 修改桌面端 | [Electron 运行与构建](../apps/desktop/README.md) · [桌面视觉层级](architecture/desktop/ui.md) |
| 开发前端 | [前端文档](frontend/README.md) · [共享设计规范](../agentskills/design/references/frontend-design.md) |
| 修改持久化 | [存储结构](backend/storage.md) · [共享迁移规范](../packages/database/README.md) |
| 开发 Agent、工具和 IM | [Agent 文档](agent/00-INDEX.md) · [English](agent/en/00-INDEX.md) · [共享 Core](../packages/core/README.md) |
| 修改执行隔离 | [共享沙盒与调用入口](../packages/sandbox/README.md) · [Linux 安装、升级与验证](../apps/web-host/deploy/bubblewrap/README.md) |
| 排查运行问题 | [已知问题](ops/known-issues.md) · [性能验证](ops/performance.md) · [LoopScope](../loopscope/README.md) |
| 验证和发布 | [回归测试](testing/README.md) · [依赖许可](development/licenses.md) · [PR 和发布](ops/release.md) |
| 数据保护 | [数据处理](security/data-handling.md) · [隐私政策](security/privacy.md) · [沙箱路径](ops/sandbox-path-privacy.md) |

## 资料与历史

[开发日志](devlog/README.md)、需求提案、重构计划和测试报告记录各自时间点的实现和验证范围。复核旧结论时，按记录对应的版本查阅源码。运行环境、启动流程和数据契约以本页链接的当前文档及对应实现为准。

新增功能应同时更新实际入口文档和相关测试。使用仓库相对路径，环境值只写变量名或合成示例。请勿将运行配置、账号资料和诊断正文写入文档。
