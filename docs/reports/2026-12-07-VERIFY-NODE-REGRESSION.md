# VERIFY：Node 回归修复与隔离验证

> 本文记录当时的版本与验证环境，历史命令仅供追溯。现行实现请查阅[架构与运行入口](../OVERVIEW.md)。

> 记录日期：2026-12-07
> 环境：本地 macOS、devserver Linux x64；数据库与 Redis 使用独立测试实例
> 对象：工作区修改，起点 `7aadfa5bb`
> 状态：Node 回归、工作区类型检查与提交前检查通过

## 修复范围

- 修复项目删除与恢复的 Undo 文件引用、过期回收目录恢复，以及数据库完整迁移后的只读兼容检查。
- 保留文件技能关联工具元数据；修复已结束父任务的合法后台子任务确认授权，继续拒绝过期或不匹配的授权。
- 修复显式授权的群主记忆检索开关，群聊仍不获得私聊业务上下文。
- 接回定时任务的附件工具注册；仅在实际 Web 投递时显示附件不支持提示，避免通知中心产生虚假的 Web 回执。
- Node 传输按快照读取进程当前默认 CA，继续进行证书校验；显式 CA 配置和桌面端固定 CA 策略保持各自边界。验证授权 CA 撤销后新连接拒绝、原快照不漂移。
- macOS SQLite 升级备份改用 Node 原生强制克隆，避免 AppleScript 子进程阻塞；克隆不可用时仍使用 SQLite 一致快照。实际升级失败回滚、备份保留和重试清理测试通过。
- 更新集成夹具中的消息 JSON、checkpoint、工作区和文件路径契约，以及当前 IM 身份、平台协议和通知保留断言。
- 修复前端类型错误及对话框测试竞态；补齐测试元数据与合法目录登记。
- 按当前接口修复 Core 与 WebHost 测试夹具，保留严格类型检查；补齐真实 checkpoint、工具端口和 SQLite 查询结果类型，不放宽生产契约。

## 验证结果

| 范围 | 结果 |
| --- | --- |
| Core 默认 Node 套件 | 2,735 通过，5 跳过 |
| Core PostgreSQL | 74 通过 |
| Desktop Node | 372 通过，7 跳过 |
| UI Vitest | 1,342 通过 |
| WebHost | 699 个 Node 文件最终均通过；2,536 项通过，9 项原有跳过 |
| IM、定时任务影响面复验 | 131 文件；848 通过，2 跳过，0 失败 |
| 生产 Host 综合定时任务 | 通过；真实 SMTP、QQ／飞书／微信协议、远程图片和私网跳转拦截 |
| Linux 文件系统 | 12 通过 |
| ACP / Email | 5 / 21 通过 |
| 类型与构建 | 工作区 `pnpm typecheck`、Core 测试类型检查及 WebHost 构建通过 |
| 测试治理 | 目录边界通过；默认元数据门禁检查 1,296 个新增条目通过 |

执行按仓库和文件串行进行。WebHost 先执行全部 699 个文件，再复验 88 个类型修正涉及的文件，最后补验 2 个失败修正；按每个文件的最后一次结果合并，699 个文件均无失败、无取消。该结果不是一次未经中断的全量绿灯运行。Python 产品测试和 Python 对照套件未执行；平台专属跳过项也不记为已通过。

## 测试脚本

正式入口见 [根测试命令](../../package.json)、[Core 套件](../../packages/core/scripts/run-tests.mjs)、[WebHost 测试](../../apps/web-host/package.json) 和 [前端测试](../../apps/ui/package.json)。主要命令：

```sh
pnpm --filter @gugu/core test
pnpm --filter @gugu/core typecheck:tests
pnpm typecheck
pnpm --dir apps/web-host build
GUGU_CORE_TEST_POSTGRES_URL="$TEST_DATABASE_URL" pnpm --filter @gugu/core test:postgres
pnpm --filter gugu-desktop test
pnpm --filter gugu-web test:run
pnpm --filter @gugu/fs test
pnpm test:metadata
pnpm test:boundaries
```

WebHost 使用未纳入仓库的临时串行调度器：`<validation-dir>/gugu-validation-full20.sh` 做全量发现，`gugu-validation-final35.sh` 复验影响面，最终使用 `gugu-validation-full56.sh`、`gugu-validation-host70.sh` 和 `gugu-validation-host72.sh` 完成全量及修正复验。每个文件以 `node --import tsx --test --test-concurrency=1` 执行，文件间只清理隔离 Redis；依赖 Python 的文件从 Node-only 集合排除。

脱敏计数和合成测试日志保留在 devserver 的受控验证目录，包含 `full56-results.json`、`host70-results.json`、`host72-results.json`、`final72-summary.json`、`core-postgres56.log`、`fs56.log`。临时脚本未作为产品功能或正式测试入口提交。测试未连接真实 Provider 或业务数据库，使用合成账号、正文和附件；事务回滚、重复投递、撤权及未知结果均有实际数据库断言。

## 清理

删除本轮本地临时数据库并停止专用 Redis，清理约 1.1 GiB 测试与构建缓存，以及此前约 2 GiB release 产物。包括残留 `.dist-build-*` 暂存目录；未将构建暂存物提交。保留业务数据库、用户文件、运行配置和仍需使用的构建输出。
