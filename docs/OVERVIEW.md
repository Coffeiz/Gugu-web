# 咕咕文档

[返回首页](../README_zh.md) · [English](OVERVIEW_en.md) · [更新日志](../CHANGELOG.md)

桌面端可以独立使用。需要浏览器访问或跨设备同步时，再部署 Web Host。两端共用工作台和 Agent，文件与账号数据各有存放位置。

## 安装、使用与维护

| 目标 | 阅读入口 |
| --- | --- |
| 管理项目和本地文件 | [功能与安装](../README_zh.md) · [产品边界](product/overview.md) · [命令行](../packages/cli/README.md) |
| 部署或升级 | [首次部署](quick-deploy.md) · [NAS、备份与恢复](ops/deploy.md) · [终端隔离](../apps/web-host/deploy/bubblewrap/README.md) |
| 选择同步范围 | [本机工作区](architecture/desktop/DATA.md) · [同步对象与冲突](../packages/sync/README.md) · [记忆](agent/07-MEMORY-AND-REFLECTION.md) |
| 使用咕咕 | [工具与技能](agent/05-TOOLS-AND-SKILLS.md) · [命令](agent/COMMANDS.md) · [即时通讯](agent/08-CHANNELS.md) |
| 了解数据去向 | [隐私政策](legal/zh/privacy.md) · [用户协议](legal/zh/terms.md) · [数据与沙箱边界](security/data-handling.md) |
| 排查问题 | [已知问题](ops/known-issues.md) · [运行恢复](agent/10-RELIABILITY.md) · [诊断](agent/11-LOOPSCOPE.md) |

## 开发与系统设计

| 修改范围 | 设计与实现 |
| --- | --- |
| 系统架构 | [共享包与宿主](architecture/README.md) · [服务入口](backend/OVERVIEW.md) · [架构决策](adr/) |
| 桌面与 Web | [桌面架构](architecture/desktop/README.md) · [Electron 开发](../apps/desktop/README.md) · [Fastify 服务](../apps/web-host/README.md) |
| 前端 | [架构](frontend/ARCHITECTURE.md) · [设计](frontend/DESIGN.md) · [同步](frontend/SYNC.md) · [安全](frontend/SECURITY.md) · [测试](frontend/TESTING.md) |
| 身份与存储 | [账号与 API](architecture/ACCOUNTS.md) · [权限](architecture/PERMISSIONS.md) · [文件生命周期](backend/storage.md) · [数据库迁移](../packages/database/README.md) |
| Agent 运行时 | [专题索引](agent/00-INDEX.md) · [请求生命周期](agent/03-AGENT-LOOP.md) · [子会话](agent/13-SUBAGENT.md) · [共享实现](../packages/core/src/agent/README.md) |
| 验证与发布 | [测试](testing/README.md) · [性能](testing/performance.md) · [CI](ops/ci.md) · [发布](ops/release.md) · [更新器](../packages/updater/README.md) |

## 参与开发与查阅历史

开始修改前阅读[开发约定](../AGENTS.md)和[开发索引](development/README.md)。[需求文档](prds/)、[开发日志](devlog/README.md)、[重构记录](refactor/)和[测试报告](reports/README.md)保留当时的方案、版本和验证范围。部署请使用上方对应版本的手册。
