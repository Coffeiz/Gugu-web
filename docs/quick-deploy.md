# 首次部署咕咕 Web

[English](quick-deploy_en.md) · [部署、升级与恢复](ops/deploy.md) · [Web Host 配置](../apps/web-host/README.md)

下列步骤用于**全新环境**。已有业务库、外部卷或自定义数据目录时，先核对 [部署手册](ops/deploy.md) 中的升级路径。桌面应用独立使用本地 SQLite，无需启动这些服务。

## 1. 准备

在仓库根目录运行 `docker compose version`，确认 Compose 支持 `up --wait`。本地构建会下载基础镜像、系统依赖和 pnpm 包。应用容器运行 Node.js 26，提供主站、管理后台和 API。PostgreSQL 18 与 Redis 8 使用各自的容器。

仅在还没有 `.env` 时，从模板创建配置文件。

```sh
(umask 077 && test ! -e .env && cp .env.example .env)
```

用密码管理器生成互不相同的随机值，填写 `SECRET_KEY`、`GUGU_DB_PASSWORD` 和 `ADMIN_PASSWORD`。管理员用户名默认为 `admin`，密码留空会拒绝登录管理后台。不要把配置文件提交到仓库。初次启动保持 `IM__RUNTIME_OWNER=disabled`。默认监听所有 IPv4 接口，管理后台也可通过该端口访问。请限制到可信网段。局域网设备使用 `http://<服务器局域网地址>:9595` 登录同一实例。仅本机使用时设置 `GUGU_HTTP_BIND=127.0.0.1`。

镜像默认启用断网的 Agent Shell 和交互终端。启用 AppArmor 的宿主需先[加载专用策略](../apps/web-host/deploy/bubblewrap/README.md)，启动后按该文档验证沙盒。

## 2. 构建、迁移与启动

```sh
docker compose build web
docker compose up -d --wait postgres redis
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js apply
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js check
docker compose up -d --wait web
docker compose ps
curl -fsS http://127.0.0.1:9595/health/ready
```

`check` 确认数据库结构和迁移账本。只在迁移成功后启动 Web。若使用已验证的 Web Host 发行镜像，在 `.env` 中设置固定的 `GUGU_NODE_WEB_IMAGE`，用 `docker compose pull web` 替换上面的构建命令。

## 3. 验收

1. 打开[管理后台](http://127.0.0.1:9595/admin/login)，用管理员账号设置模型并测试连接。
2. 在[主站](http://127.0.0.1:9595/)使用普通账号登录。新建项目、上传一份测试文件并刷新，检查内容可读。
3. 运行 `docker compose restart web`，等就绪后再次核对文件及设置。IM 需要单独启用。

## 4. 常见问题

- `/health` 返回成功而 `/health/ready` 失败时，检查 PostgreSQL 连接和迁移状态。使用 `docker compose logs --tail=100 web` 在本机排查，分享前脱敏。
- 端口冲突时修改 `GUGU_HTTP_PORT`。远程访问需配置 HTTPS、反向代理、管理员允许的 Host 及网络访问范围。
- 暂停用 `docker compose stop`。保留命名卷与密钥。删除卷会同时丢失数据库、附件、配置和日志。
