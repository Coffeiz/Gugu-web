# 咕咕 Web Host

把咕咕部署在自己的服务器或 NAS 上，就能从浏览器打开工作空间，也能让桌面端通过这台服务器同步数据。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 第一次部署 | 按 [Docker 快速部署](../../docs/quick-deploy.md) 启动一个容器，里面已包含网页端、管理后台、PostgreSQL 和 Redis |
| 已经有服务器地址 | [连接桌面端](#连接桌面端) |
| 升级或迁移服务器 | 先看[备份与恢复](../../docs/ops/deploy.md#升级备份与恢复)，再按[部署手册](../../docs/ops/deploy.md)操作 |
| 修改代码 | [从源码运行](#从源码运行) |

## 连接桌面端

1. 在桌面端登录窗口选择「自定义服务器」。
2. 填写浏览器打开工作台时使用的根地址，例如 `https://gugu.example.org`。不要附加 `/admin` 或 `/api`。
3. 用这台服务器上的账号登录。如果服务器开放注册，也可以先注册，再登录。
4. 打开「隐私与同步」，选择是否开启自动同步。

**哪些内容会同步？** 项目、联系人、日历活动、普通笔记和画布可以跨设备同步。工作文件和附件留在原设备。个人记忆与对话由「记忆同步」单独控制，默认关闭。

## 管理服务器

默认管理入口是 `/admin`。如果改过 `ADMIN_SECURITY_PATH`，请使用[自定义入口](../../docs/ops/deploy.md#后台安全入口)。

| 场景 | 要检查的设置 |
| --- | --- |
| 网页能打开，但无法读取项目 | 检查 PostgreSQL 连接和迁移状态。数据库不可用时，仍可进入后台检查连接配置 |
| 需要注册邮箱验证 | 先配置 SMTP 并测试发信，再开启「注册邮箱验证」。注册限流和验证码都需要 Redis |
| 接入聊天软件 | 只在一个实例设置 `IM__RUNTIME_OWNER=node`。默认值 `disabled` 不处理传入消息 |
| 需要执行终端命令 | 在后台检查 Linux 沙盒状态。原生 Linux 部署需先运行 [Bubblewrap 安装器](deploy/bubblewrap/README.md) |
| 核对网页版本 | 打开 `/version.json`，查看当前静态资源的构建版本 |

**迁移前请备份数据、配置和凭据主密钥。** 一体化镜像需要保留 `/data` 和 `/config` 两个挂载目录。如果用 `CREDENTIALS_MASTER_KEY_FILE` 单独指定了主密钥文件，也要一并备份。更换主密钥后，原有的模型凭据将无法解密。

<details>
<summary>关闭网页后也想收到提醒</summary>

站内通知无需额外配置。要启用浏览器后台推送，站点需使用 HTTPS，数据库需完成迁移，服务器需能访问浏览器的推送服务。

在仓库根目录生成一次 VAPID 密钥，同一部署的所有实例共用一组。

```sh
corepack pnpm --filter ./apps/web-host exec web-push generate-vapid-keys
```

- 将公钥和私钥分别配置到 `GUGU_WEB_PUSH_PUBLIC_KEY` 和 `GUGU_WEB_PUSH_PRIVATE_KEY`。更换密钥后需要重新订阅。
- 将 `GUGU_WEB_PUSH_SUBJECT` 设为运维联系邮箱（`mailto:`）或 HTTPS 联系地址。

用户在浏览器中允许通知后即可接收提醒。iPhone 和 iPad 用户需先把站点添加到主屏幕，再从主屏幕打开。通知横幅只显示通用提示，登录后可查看正文。

</details>

<details>
<summary>配置文件和日志在哪里？</summary>

| 内容 | 从源码运行 | 一体化镜像 |
| --- | --- | --- |
| 运行配置 | `apps/web-host/config.override.json` | `/config/config.override.json` |
| 日志目录 | `apps/web-host/logs/` | `/data/logs/` |

可用 `GUGU_CONFIG_OVERRIDE_FILE` 指定配置文件，用 `GUGU_LOG_FILE` 指定日志文件。后台保存配置前，目标文件必须是有效的 JSON。全新安装可从 `{}` 开始，已有配置请勿覆盖。

排查问题先看 `gugu.log`，网关事件看 `gugu-gateway.log`。运维人员可用同一个 `incident` 在受限的 `gugu-diag.log` 中查找详情。不要公开诊断日志。

</details>

## 从源码运行

需要 Node.js 26.13 或更新的 26.x、pnpm 12.30.1、PostgreSQL 15+ 和 Redis。已有开发环境时，直接在两个终端分别启动服务端和网页端。

<details>
<summary>首次开发：配置环境、安装依赖和初始化数据库</summary>

参照 [环境变量示例](.env.example) 为启动进程设置以下变量。开发时请使用专用数据库和存储目录，避免改动已有工作空间。

| 变量 | 用途 |
| --- | --- |
| `SECRET_KEY` | 服务密钥 |
| `GUGU_WEBUI_DATABASE_URL` | PostgreSQL 连接地址，迁移和启动必须指向同一个数据库及 schema |
| `GUGU_WEBUI_REDIS_URL` | Redis 连接地址 |
| `STORAGE__LOCAL_PATH` | 本地文件存储目录 |
| `ADMIN_PASSWORD` | 需要登录管理后台时设置 |

在仓库根目录安装依赖并初始化数据库。

```sh
corepack pnpm install --filter '{./apps/web-host}...' --filter '{./apps/ui}...' --frozen-lockfile
corepack pnpm --filter ./apps/web-host build
corepack pnpm --filter ./apps/web-host migrate apply
corepack pnpm --filter ./apps/web-host migrate check
```

`apply` 会写入数据库，`check` 只检查状态。如果看到 `pending`，请核对连接目标和[数据库迁移说明](../../packages/database/README.md)。

</details>

在仓库根目录执行以下命令。

```sh
# 终端 1，启动服务端
corepack pnpm --filter ./apps/web-host dev

# 终端 2，启动网页端，打开终端显示的地址
corepack pnpm dev:web
```

服务端代码或共享包编译产物变化时，Web Host 会重启，正在处理的请求可能中断。

### 验证修改

- 快速测试用 `corepack pnpm --filter ./apps/web-host test:fast`。完整集成测试需要隔离环境，见[测试手册](../../docs/testing/README.md)。
- 验证生产静态资源时，先执行 `corepack pnpm build:web`，再运行 `corepack pnpm --filter ./apps/web-host start`。

## 后端代码导航

[服务启动](src/startup/server.ts) 负责进程生命周期。[应用装配](src/startup/app.ts) 组合路由依赖，账号注册与资料更新见 [accounts.ts](src/startup/accounts.ts)。[Agent 装配](src/startup/agent.ts) 分别接入[用户工具](src/startup/owner-tools.ts)和[记忆反思](src/startup/reflection.ts)。

业务实现按领域放在 [modules](src/modules/)，外部依赖放在 [adapters](src/adapters/)，后台执行放在 [workers](src/workers/)。跨端改动先核对[双宿主模块边界](../../docs/architecture/README.md#双宿主模块边界)。

## 继续阅读

[后端架构与请求处理](../../docs/backend/OVERVIEW.md) · [Agent 权限与审批](../../docs/architecture/PERMISSIONS.md) · [沙盒与文件访问](../../packages/sandbox/README.md) · [Docker 环境变量](../../docs/ops/deploy.md#docker-环境变量)
