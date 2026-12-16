# Web Host 部署手册

[快速部署](../quick-deploy.md) · [数据库迁移契约](../../packages/database/README.md) · [Web Host 功能和设置](../../apps/web-host/README.md) · [发版流程](release.md)

## 1. 选择部署方式

| 环境 | 入口 | 持久化与边界 |
| --- | --- | --- |
| Compose 自部署 | [docker-compose.yml](../../docker-compose.yml) 与 [.env.example](../../.env.example) | 创建应用、PostgreSQL 19 和 Redis 8 服务，自动创建五个命名卷 |
| 外置数据库和 Redis | [apps/web-host/deploy/compose.yaml](../../apps/web-host/deploy/compose.yaml) 与 [Web Host 环境模板](../../apps/web-host/.env.example) | 只启动 `gugu-webui`，服务连接由部署方提供，一个命名卷挂载到 `/data` |
| 原生 Linux 服务 | [原生 Web Host](../../apps/web-host/README.md) 和 [Bubblewrap](../../apps/web-host/deploy/bubblewrap/README.md) | 独立非 root 服务账号，管理员配置隔离运行根并执行就绪检查 |

应用镜像由根 [Dockerfile](../../Dockerfile) 多阶段构建。构建阶段用锁文件安装工作区依赖，编译共享包、Web Host 和主站、Admin，按各包清单收集运行依赖，清除开发观测入口。运行阶段使用 Node.js 26 的 `node` 用户，包含媒体转换需要的 FFmpeg 和 FFprobe。HTTP 监听 9595，静态资源来自 `/app/apps/ui/dist`。主站、管理端、API 和流式消息共用一个来源。

Compose 中应用容器与 PostgreSQL、Redis 独立运行。Web 容器不挂载宿主 Docker 套接字，默认启用断网终端和 Agent Shell。使用 AppArmor 的主机需先[加载容器策略](../../apps/web-host/deploy/bubblewrap/README.md)。桌面端通过 HTTP 与服务端交换支持的账号和同步数据，本地 SQLite、IPC 和桌面文件访问由 Electron 管理。

## 2. 连接、账号与密钥

首次部署按[快速部署](../quick-deploy.md)操作。以下变量属于各自的环境模板，配置时核对选用的 Compose 文件。不要将真实环境文件、带凭据的连接串、诊断日志或完整 Compose 渲染结果提交到 Git。

| 参数 | 作用 |
| --- | --- |
| `SECRET_KEY` | 签发和校验会话等服务凭据。必须独立生成，在同一部署中保持一致 |
| `ADMIN_USERNAME`、`ADMIN_PASSWORD` | 管理后台登录。密码未配置时拒绝登录，不会创建可用的默认密码 |
| `GUGU_ADMIN_ALLOWED_HOSTS` | 根 Compose 传给 `ADMIN_ALLOWED_HOSTS`。使用反向代理时核对实际 Host |
| `GUGU_HTTP_BIND`、`GUGU_HTTP_PORT` | 两份 Compose 默认发布到 `0.0.0.0:9595`，主站、管理后台与 API 共用端口。防火墙应仅允许可信网段访问。仅本机使用时设为 `127.0.0.1`。单应用 Compose 的端口变量为 `GUGU_WEBUI_PUBLISHED_PORT` |
| `GUGU_DB_USER`、`GUGU_DB_NAME`、`GUGU_DB_PASSWORD` | 配套 PostgreSQL 初始化账号、库和口令。首次初始化后，修改变量不会轮换数据库已有口令 |
| `GUGU_REDIS_PASSWORD`、`GUGU_REDIS_IMAGE` | 配套 Redis 的认证与镜像。持久化使用 AOF，升级前核对现有版本 |
| `GUGU_WEBUI_DATABASE_URL`、`GUGU_WEBUI_REDIS_URL` | 单应用 Compose 使用这两个变量连接独立部署的 PostgreSQL 和 Redis，地址必须从应用容器可达 |
| `IM__RUNTIME_OWNER` | 默认 `disabled`，只在一个实例设置 `node`。启动前检查 Redis 和账号绑定，实例使用 PostgreSQL 归属锁 |

根 Compose 的 [容器入口](../../apps/web-host/deploy/production-entry.mjs) 编码分项连接信息并启动指定的 Node 命令。生产环境中，连接和存储由部署环境优先管理。独立 Redis 口令 `GUGU_WEBUI_REDIS_PASSWORD` 优先于 URL 内口令。更改环境变量后要重建容器。不要将管理员 Web 密码、数据库口令或 BYOK 主密钥互相复用。

### 在飞牛 fnOS 中从镜像创建容器

默认镜像使用单容器模式（`GUGU_EMBEDDED_DEPS=1`）。启动程序准备挂载权限，以独立的 postgres、redis、node 用户运行数据库、缓存和 Web Host。两份 Compose 显式选择 `runtime` 构建阶段，继续使用独立数据库。

1. 映射 TCP 9595，填写 `ADMIN_USERNAME`、`ADMIN_PASSWORD`。内置模式下数据库、Redis 地址留空。若限制管理入口，填写 `ADMIN_ALLOWED_HOSTS`。
2. 为 `/data` 和 `/config` 分别绑定专用可写目录。程序会调整目录权限。用户文件在 `/data/users`，数据库在 `/data/postgres`，Redis 在 `/data/redis`，模型密钥在 `/data/byok`，日志在 `/data/logs`。两个挂载一起备份和恢复。
3. 首次启动时自动生成未提供的服务密钥和内置数据库口令，保存在 `/config` 下。显式提供的口令和密钥须在重建时沿用。默认命令初始化 PostgreSQL 19、启动仅监听本机的数据库和 Redis、执行迁移后启动应用。访问 `/health/ready` 验证。
4. 使用外部服务时设置 `GUGU_EMBEDDED_DEPS=0`，填写 `GUGU_DB_HOST`、`GUGU_DB_PORT`、`GUGU_DB_USER`、`GUGU_DB_PASSWORD`、`GUGU_DB_NAME` 或完整数据库地址。外部 Redis 可选。单容器默认命令会对指定数据库执行迁移，接入已有数据库前先备份。

升级前检查 `/data/postgres/PG_VERSION`。17、18 等旧版本需要先用原版本导出，在独立的 19 实例中恢复验证。旧版 Python 表结构和压平前的迁移台账须另行核对，禁止强制写入新的基线。原 Compose 使用 18 的部署应在升级前固定原数据库镜像，完成迁移再切换到 19。

## 3. 持久化

| 根 Compose 卷 | 容器路径 | 内容 |
| --- | --- | --- |
| `pgdata` | `/var/lib/postgresql` | PostgreSQL 19 的数据库目录与迁移账本 |
| `redisdata` | `/data`（Redis） | AOF、运行队列和缓存 |
| `webdata` | `/data`（Web） | `users/` 用户目录和 `byok/.byok-master-key` |
| `gugu_config` | `/config` | `config.override.json`。新镜像内预置空 JSON 对象，已有卷内容优先 |
| `gugu_logs` | `/app/logs` | 常规日志和受限诊断日志 |

单应用 Compose 的数据根同为 `/data/users`，但配置文件是 `/data/config.override.json`，密钥为 `/data/keys/.byok-master-key`，日志在 `/data/logs`。管理端需要可读写、格式有效的配置文件，并需要所在目录的原子替换权限。首次部署仅在确认文件不存在时初始化空对象。不要用空对象重置无法解析的配置。

用户附件、文件库、技能与记忆的目录见[存储说明](../backend/storage.md)。数据库、文件数据和原密钥必须成套恢复。用户自定义模型凭据依赖对应的密钥版本。

## 4. 自部署启动与升级

Web Host 使用同一个应用镜像。以下命令适用于根 Compose 和根目录的 `.env`。外置数据库和 Redis 的部署见下一节。

已有部署切换时，先备份并核实原 Compose 项目名、数据库和 Redis 卷、配置卷、日志卷及用户数据挂载。根 Compose 默认创建命名卷，无法自动识别原来的外部卷和宿主目录。使用自管的 Compose 覆盖文件显式映射原存储，核对渲染后的挂载与连接配置，再执行升级。若原来通过完整连接串使用外部服务，请沿用原服务地址。不要把不同大版本的数据库目录直接挂给 PostgreSQL 19。

Web 容器以 `node` 用户运行。确保数据目录、配置卷及日志卷允许该用户读写。启动服务时会创建缺失的 `users/`，保留已有数据和权限。该子目录须为真实目录。迁移和检查命令不创建它。BYOK 密钥目录由密钥服务按需创建。

以下命令从仓库根目录运行，适用于已核对的环境。每步成功后再进入下一步。选择发行镜像时，用带固定版本或摘要的 `GUGU_NODE_WEB_IMAGE` 与 `pull web` 代替 `build web`。

```sh
docker compose config --quiet
docker compose build web
docker compose up -d --wait postgres redis
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js check
```

`check` 是只读命令。退出码 2 且状态 `pending` 表示有待应用的迁移。先核对数据库、schema 和备份，再运行以下步骤。结构漂移、未知修订、校验和异常及连接失败均应先排查，禁止跳过校验或手工伪造迁移记录。

```sh
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js apply
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js check
docker compose up -d --wait web
```

## 5. 仅运行应用

外部数据库使用 PostgreSQL 15 或更新版本。将 [Web Host 模板](../../apps/web-host/.env.example) 的参数安全提供给 `apps/web-host/.env`。先准备独立服务、库与角色，确认容器能访问目标服务。容器内回环地址只指向当前容器。

```sh
docker compose --env-file apps/web-host/.env -f apps/web-host/deploy/compose.yaml build gugu-webui
docker compose --env-file apps/web-host/.env -f apps/web-host/deploy/compose.yaml run --rm --no-deps gugu-webui node apps/web-host/dist/migrate.js apply
docker compose --env-file apps/web-host/.env -f apps/web-host/deploy/compose.yaml run --rm --no-deps gugu-webui node apps/web-host/dist/migrate.js check
docker compose --env-file apps/web-host/.env -f apps/web-host/deploy/compose.yaml up -d --wait
```

## 6. 网络和验收

Web Host 首次就绪后，用与启动时相同的部署环境再运行一次 `migrate.js check`。应用会在 `public` 业务表上安装同步触发器，正常状态仍应返回 `applied`。若提示结构不兼容，检查目标库、schema、镜像版本和[同步触发器](../../packages/database/README.md)是否齐全、启用且定义一致。不要删除迁移账本或手动改写结构指纹。

只向用户开放应用入口。TLS 终止和来源限制由反向代理或入口服务负责，转发原始 Host，支持 HTTP 流和 WebSocket 升级。SSE 路径关闭响应缓冲，使用足够长的空闲超时。数据库和 Redis 只对可信服务网络开放。

- `GET /health` 检查进程，`GET /health/ready` 检查运行就绪。数据库不可用时管理配置入口可能仍可访问，不能据此判断业务已就绪。
- 检查 `/projects`、`/admin/login` 和 `/api/v1/auth/capabilities`。用合成测试账号验证登录、项目、历史聊天附件、文件读写和 SSE 更新。重建 Web 容器后再次验证。
- IM 先用单个测试账号检查一条消息只产生一次处理，再检查进程重启、重复入站去重与附件。若归属锁冲突，检查既有运行实例，不能绕过锁。
- 常规排查从 `docker compose ps` 与 `docker compose logs --tail=100 web` 开始。受限诊断日志只供有权限的维护者使用。

## 7. 升级、备份与恢复

管理后台的「版本更新」通过 `GET /api/v1/admin/update/status` 读取部署方式。Compose 由部署管理员手动更新 Web Host 镜像。其他方式请先确认服务启动方式和存储位置。后台没有启动更新或回滚的写入接口。

1. 记录当前镜像摘要、Compose 项目名、外部卷和数据目录。备份运行环境文件、配置、数据库、Redis、用户文件、提示词覆盖和全部密钥，检查备份能在隔离环境恢复。
2. 先在副本上验证版本、迁移账本与附件。对不受当前迁移契约支持的数据库，保留原系统和完整备份，另建目标库验证导入，禁止在业务库强行初始化。
3. 预构建或拉取新应用，停止原写入进程及 IM 消费，再做最终一致性备份。每个数据库或 Redis 数据卷同时只能由一个服务实例使用。
4. 执行对应配置的迁移和就绪检查。完成主站、管理后台、附件、凭据、定时任务和 IM 验收后再恢复流量。
5. 出现问题时先停新写入。若存储结构已改变，先恢复同一时间点的库、用户目录、Redis、配置和密钥，再用之前的镜像启动，重复就绪和数据验收。不要用删除卷的命令做升级或排障。
