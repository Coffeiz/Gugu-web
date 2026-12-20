# 测试维护配置

[性能对照](performance.md) · [跨请求推理状态验收](llm23-provider-state-validation.md) · [CI 模式](../ops/ci.md)

## 回归测试与主动验证脚本

在仓库根目录安装锁定的 Node 和 pnpm 依赖后选择对应回归层。路径与必需服务见 [Gugu CI](../ops/ci.md)。回归使用合成数据，真实模型调用、诊断和性能实验单独授权。

| 测试位置 | 运行命令（前缀 `corepack pnpm`） | 范围 |
| --- | --- | --- |
| `packages/core/tests/` | `--filter @gugu/core test:unit`、`test:ipc`、`test:parity`、`test:all` | [套件清单](../../packages/core/tests/suites.json)、业务契约、跨进程与双库 |
| `apps/web-host/tests/` | `--filter ./apps/web-host test:fast`、`--filter ./apps/web-host test` | Fastify 路由、服务装配、数据库、Redis 与 IM 交付 |
| `apps/desktop/tests/` | `--filter ./apps/desktop test` | Electron 宿主、preload、来源和生命周期。完整包另做[冒烟](../../apps/desktop/README.md) |
| `apps/ui/tests/` | `--filter ./apps/ui test:run` | Vitest 组件与共享逻辑 |
| `apps/ui/e2e/` | `--filter ./apps/ui test:e2e:stable` | 真实浏览器、Vite 与 Web Host 的稳定路径 |
| `scripts/`、`loopscope/` 和各领域包 | 见各包脚本及 [Docker 验证](../../.github/workflows/ci-docker.yml) | 构建、发布、依赖、观测和独立领域回归 |

根入口 `test:unit`、`test:integration`、`test:e2e` 和 `test:all` 按 [run-test-tier.ts](../../scripts/tests/run-test-tier.ts) 编排。`test:fast` 用于快速反馈，`test:affected` 按变更选取检查。没有准备浏览器服务时可用 `test:all --skip-e2e`，报告时单独列出未覆盖项。

当目标分支和默认主线不同时，为 `test:metadata` 和 `test:affected` 指定相同的比较基线。以从本地 `v2.0` 开出的分支为例，在仓库根目录运行以下命令。受影响测试会按变更启动集成套件，运行前先按下节隔离数据库和运行配置。

```sh
GITHUB_BASE_SHA=v2.0 corepack pnpm test:metadata
GITHUB_BASE_SHA=v2.0 corepack pnpm test:affected
```

## 集成测试环境

1. 使用可销毁的独立 PostgreSQL、Redis 和临时文件目录。不要复用用户数据库、配置、真实 Bot 或当前业务账号。Web 全量测试优先选 Linux，安装 FFmpeg 和 FFprobe。
2. 将 `GUGU_CORE_TEST_POSTGRES_URL` 指向专用 Core 数据库。Web Host 的 `GUGU_WEBUI_TEST_DATABASE_URL`、`GUGU_IM_GATEWAY_TEST_DATABASE_URL` 和 `GUGU_DESKTOP_AUTH_TEST_DATABASE_URL` 指向专用 Web 测试库。账号需能在对应库创建临时 schema。桌面认证与同步安装测试使用 `GUGU_DESKTOP_AUTH_TEST_DATABASE_URL`，记忆压缩同步测试使用 `GUGU_WEBUI_TEST_DATABASE_URL`。这些测试会创建和销毁随机命名的临时数据库，对应测试角色还需要建库权限。服务测试使用正式迁移和合成数据。
3. Redis 按测试域隔离。在专用实例中将 `GUGU_WEBUI_TEST_REDIS_URL`、`GUGU_IM_GATEWAY_TEST_REDIS_URL`、`GUGU_IM_BOOTSTRAP_TEST_REDIS_URL`、`GUGU_DESKTOP_AUTH_TEST_REDIS_URL`、`GUGU_TEST_REDIS_URL`、`GUGU_WORKER_TEST_REDIS_URL` 依次指向逻辑库 9、1、2、3、4、5。不要并发运行共享同一组租约或清理同一逻辑库的套件。
4. 参照 [Web Host](../../apps/web-host/README.md) 初始化隔离实例，`GUGU_CONFIG_OVERRIDE_FILE` 指向临时配置，存储根与密钥路径均使用临时目录。构建共享包和宿主，执行 `migrate apply` 及 `migrate check`。从 `apps/web-host/` 串行运行 `corepack pnpm exec node --import tsx --test --test-concurrency=1 --test-timeout=120000 "tests/**/*.test.ts"`。
5. 浏览器回归启动 [模型替身](../../scripts/tests/mock-llm.ts)、测试 Web Host 和 Vite，设置 `VITE_API_PROXY_TARGET` 与测试账号的 `PLAYWRIGHT_USERNAME`、`PLAYWRIGHT_PASSWORD`。只对合成账号执行写入。外部服务条件不满足的跳过项不能计为已通过。

以下集成用例需要额外的本地环境。运行前按需设置，结束后关闭测试服务并清除临时文件。

| 额外验证 | 环境与条件 |
| --- | --- |
| 定时任务互斥和列表读取 | `GUGU_TEST_REDIS_SOCKET` 指向独立 Redis 实例的 Unix 套接字，测试进程能调用 `redis-cli`。生产命令适配器另用 `GUGU_TEST_REDIS_URL` 验证。 |
| 反馈邮件投递 | `GUGU_TEST_SMTP_CERT_DIR` 指向含 `cert.pem` 和 `key.pem` 的临时测试目录。证书应使用专属主题（如 `CN=gugu-synthetic-smtp.test`）和 `subjectAltName=IP:127.0.0.1`，避免和定时任务测试的 `CN=localhost` 证书冲突。仅在这些测试进程中通过 `NODE_EXTRA_CA_CERTS` 指定测试 CA。邮件由测试内的本地收件器接收。 |
| 真实 Shell、子任务与交互终端 | 在隔离 Linux 测试机按 [Bubblewrap 安装说明](../../apps/web-host/deploy/bubblewrap/README.md) 准备独立 Debian 根和 PTY 启动器。以非 root 账号运行，确保用户会话总线可用（可用 `systemd-run --user --wait --pipe /usr/bin/true` 验证系统命令执行环境），设置 `GUGU_BUBBLEWRAP_TEST_ROOTFS=/var/lib/gugu-sandbox/rootfs`。 |

新增行为测试使用 `*.test.ts`、`*.test.ts` 或 `*.spec.ts`，放入所属目录。人工诊断和实验脚本单独命名，说明访问范围、成本与回收方式。确认的缺陷用稳定断言覆盖，禁止把一次性探针、网络凭据或用户数据纳入回归。

## 新增测试元数据

运行 `corepack pnpm test:metadata:generate <测试文件路径>` 生成草稿，随后填写空字段并确认推断的领域和 CI；`keyBehavior` 须描述具体回归行为。元数据按测试目录分片，校验和盘点自动合并并拒绝重复路径。

`runtime-*` 分片登记运行时迁移后的既有测试，按应用或包归档；生产入口使用实际源码路径或公开包入口，行为描述对应测试用例。修改或移动这些测试时同步维护原条目，避免重复登记到其他分片。元数据登记不代表该测试已执行，验收结果以对应报告为准。

新增自动回归测试文件必须放入对应测试目录，并在 `metadata/` 分片增加同路径条目。主动验证脚本不登记为自动回归测试：

```json
{
  "apps/ui/tests/example-feature/example.test.ts": {
    "domain": "frontend-ui",
    "layer": "L0",
    "owner": "apps/ui",
    "productionEntry": "被测模块或入口",
    "keyBehavior": "关键回归行为",
    "ci": "test:fast"
  }
}
```

`test:metadata` 只阻断真正新增的测试文件；改名或修改已有测试仍由自动清单维护，避免一次性改写全部旧文件。

## Skip 策略

`skip-policy.json` 中每个实际 skip 都必须有 owner、原因、替代验收路径和到期日期。月度维护入口会阻断缺失、失联或到期的 skip。

## 历史验收资料

本目录下的 `node-*.md`、`node-*.json` 和 `provider-audit-*.json` 留存各阶段的验收记录。清单中的路径、用例名称和数量对应当时的提交。当前可运行的用例以本页入口、各包命令及测试元数据为准。
