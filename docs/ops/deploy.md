# Web Host 部署手册

[快速部署](../quick-deploy.md) · [数据库迁移契约](../../packages/database/README.md) · [Web Host 功能和设置](../../apps/web-host/README.md) · [发版流程](release.md)

## 1. 选择部署方式

| 环境 | 入口 | 持久化与边界 |
| --- | --- | --- |
| 首次部署 | [docker-compose.yml](../../docker-compose.yml) 与 [.env.example](../../.env.example) | 创建应用、PostgreSQL 18 和 Redis 8 服务，自动创建五个命名卷 |
| 已管理卷和数据目录 | [docker-compose.node.prod.yml](../../docker-compose.node.prod.yml) 与 [.env.node.prod.example](../../.env.node.prod.example) | 复用根 Compose 的服务定义，显式指定四个外部卷，绑定已有的数据目录 |
| 外置数据库和 Redis | [apps/web-host/deploy/compose.yaml](../../apps/web-host/deploy/compose.yaml) 与 [Web Host 环境模板](../../apps/web-host/.env.example) | 只启动 `gugu-webui`，服务连接由部署方提供，一个命名卷挂载到 `/data` |
| 需要隔离终端的 Linux 环境 | [原生 Web Host](../../apps/web-host/README.md) 和 [Bubblewrap](../../apps/web-host/deploy/bubblewrap/README.md) | 独立非 root 服务账号，管理员配置隔离运行根并执行就绪检查 |

应用镜像由根 [Dockerfile](../../Dockerfile) 多阶段构建。构建阶段用锁文件安装工作区依赖，编译共享包、Web Host 和主站、Admin，按各包清单收集运行依赖，清除开发观测入口。运行阶段使用 Node.js 26 的 `node` 用户，包含媒体转换需要的 FFmpeg 和 FFprobe。HTTP 监听 9595，静态资源来自 `/app/apps/ui/dist`。主站、管理端、API 和流式消息共用一个来源。

应用容器与 PostgreSQL、Redis 独立运行。Web 容器不挂载宿主 Docker 套接字，默认关闭终端和 Agent Shell。桌面端通过 HTTP 与服务端交换支持的账号和同步数据，本地 SQLite、IPC 和桌面文件访问由 Electron 管理。

## 2. 连接、账号与密钥

首次部署按[快速部署](../quick-deploy.md)操作。以下变量属于各自的环境模板，配置时核对选用的 Compose 文件。不要将真实环境文件、带凭据的连接串、诊断日志或完整 Compose 渲染结果提交到 Git。

| 参数 | 作用 |
| --- | --- |
| `SECRET_KEY` | 签发和校验会话等服务凭据。必须独立生成，在同一部署中保持一致 |
| `ADMIN_USERNAME`、`ADMIN_PASSWORD` | 管理后台登录。密码未配置时拒绝登录，不会创建可用的默认密码 |
| `GUGU_ADMIN_ALLOWED_HOSTS` | 根 Compose 传给 `ADMIN_ALLOWED_HOSTS`。使用反向代理时核对实际 Host |
| `GUGU_HTTP_BIND`、`GUGU_HTTP_PORT` | 根 Compose 默认只发布到 `127.0.0.1:9595`。单应用 Compose 的端口变量为 `GUGU_WEBUI_PUBLISHED_PORT` |
| `GUGU_DB_USER`、`GUGU_DB_NAME`、`GUGU_DB_PASSWORD` | 配套 PostgreSQL 初始化账号、库和口令。首次初始化后，修改变量不会轮换数据库已有口令 |
| `GUGU_REDIS_PASSWORD`、`GUGU_REDIS_IMAGE` | 配套 Redis 的认证与镜像。持久化使用 AOF，升级前核对现有版本 |
| `GUGU_WEBUI_DATABASE_URL`、`GUGU_WEBUI_REDIS_URL` | 外置服务连接。生产 Compose 可在 `.env.node.prod` 中传入，完整 URL 优先于分项拼接。单应用 Compose 必须提供独立可达的服务地址 |
| `IM__RUNTIME_OWNER` | 默认 `disabled`，只在一个实例设置 `node`。启动前检查 Redis 和账号绑定，实例使用 PostgreSQL 归属锁 |

根 Compose 的 [生产入口](../../apps/web-host/deploy/production-entry.mjs) 编码分项连接信息并启动指定的 Node 命令。生产环境中，连接和存储由部署环境优先管理。独立 Redis 口令 `GUGU_WEBUI_REDIS_PASSWORD` 优先于 URL 内口令。更改环境变量后要重建容器。不要将管理员 Web 密码、数据库口令或 BYOK 主密钥互相复用。

## 3. 持久化

| 根 Compose 卷 | 容器路径 | 内容 |
| --- | --- | --- |
| `pgdata` | `/var/lib/postgresql` | PostgreSQL 18 的数据库目录与迁移账本 |
| `redisdata` | `/data`（Redis） | AOF、运行队列和缓存 |
| `webdata` | `/data`（Web） | `users/` 用户目录和 `byok/.byok-master-key`。生产配置改用 `GUGU_DATA_HOST_DIR` 绑定目录 |
| `gugu_config` | `/config` | `config.override.json`。新镜像内预置空 JSON 对象，已有卷内容优先 |
| `gugu_logs` | `/app/logs` | 常规日志和受限诊断日志 |

单应用 Compose 的数据根同为 `/data/users`，但配置文件是 `/data/config.override.json`，密钥为 `/data/keys/.byok-master-key`，日志在 `/data/logs`。管理端需要可读写、格式有效的配置文件，并需要所在目录的原子替换权限。首次部署仅在确认文件不存在时初始化空对象。不要用空对象重置无法解析的配置。

用户附件、文件库、技能与记忆的目录见[存储说明](../backend/storage.md)。数据库、文件数据和原密钥必须成套恢复。用户自定义模型凭据依赖对应的密钥版本。

## 4. 外部卷与生产部署

生产模板对 `GUGU_PG_VOLUME`、`GUGU_REDIS_VOLUME`、`GUGU_CONFIG_VOLUME`、`GUGU_LOG_VOLUME` 使用外部卷。逐个核实实际卷名、所有者和内容。绑定的 `GUGU_DATA_HOST_DIR` 必须已存在。服务启动时会在该目录内创建缺失的 `users/`，保留已有数据和权限。该子目录必须是可读写的真实目录。迁移和检查命令不创建它。BYOK 密钥目录由密钥服务按需创建。Web 容器使用镜像中的 `node` 用户运行。先按部署环境的 UID 映射核对数据目录、配置卷和日志卷的读写权限，确认可以创建子目录并原子替换配置文件。保留原有文件所有权和密钥权限，避免对整个数据目录递归放开权限。不要直接把其他 PostgreSQL 大版本的数据目录挂给 PostgreSQL 18。大版本变化应先在离线副本上完成数据库工具规定的升级或逻辑导入。

以下命令从仓库根目录运行，适用于已核对的环境。每步成功后再进入下一步。选择发行镜像时，用带固定版本或摘要的 `GUGU_NODE_WEB_IMAGE` 与 `pull web` 代替 `build web`。

```sh
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml config --quiet
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml build web
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml up -d --wait postgres redis
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml run --rm --no-deps web apps/web-host/dist/migrate.js check
```

`check` 是只读命令。退出码 2 且状态 `pending` 表示有待应用的迁移。先核对数据库、schema 和备份，再运行以下步骤。结构漂移、未知修订、校验和异常及连接失败均应先排查，禁止跳过校验或手工伪造迁移记录。

```sh
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml run --rm --no-deps web apps/web-host/dist/migrate.js apply
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml run --rm --no-deps web apps/web-host/dist/migrate.js check
docker compose --env-file .env.node.prod -f docker-compose.node.prod.yml up -d --wait web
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
