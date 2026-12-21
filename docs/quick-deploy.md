# 首次部署 Web Host

> 脚本安装适用于同时包含 `compose.yaml` 和 `apps/web-host/deploy/install.sh` 的版本。缺少任一文件时，请使用同版本镜像，按[部署手册](ops/deploy.md)手动创建单个容器。

[文档导航](OVERVIEW.md) · [English](quick-deploy_en.md) · [NAS、升级与备份](ops/deploy.md)

仅使用桌面端无需部署服务器。以下步骤适用于**没有旧实例或数据卷**的主机。已有数据请先读[升级步骤](ops/deploy.md#升级备份与恢复)。

## 1. 准备配置

准备 Docker、支持 `env_file.format: raw` 的 Compose 和 POSIX Shell。使用 Linux 容器，支持 amd64 与 arm64。进入对应版本的仓库根目录，检查[配置样例](../.env.example)。

```sh
cp -n .env.example .env
chmod 600 .env
```

编辑 `.env`，为 `ADMIN_PASSWORD` 设置独立的强密码。默认管理员名为 `admin`。不要提交此文件。应用、PostgreSQL 19 和 Redis 在一个容器中运行，无需另建数据库。

其他设置见 [Docker 环境变量](ops/deploy.md#docker-环境变量)，包括后台域名、站点地址、IM 和 Shell。

## 2. 检查并启动

默认从当前源码构建。使用发布镜像时，先按[镜像选择说明](ops/deploy.md#镜像与平台)拉取并在当前 Shell 导出 `GUGU_IMAGE`。安装器通过环境变量读取镜像和端口，`.env` 只传入容器。

```sh
sh apps/web-host/deploy/install.sh --check
sh apps/web-host/deploy/install.sh
```

`--check` 检查 Docker 和 Compose 配置，不启动容器。请先审核安装脚本 `apps/web-host/deploy/install.sh`，满足条件时它会尝试加载专用 AppArmor 策略，可能需要管理员权限。只需网页功能时，第二条命令加 `--web-only`，跳过沙盒配置。

### 可选方式：仅用 Docker 运行网页服务

没有 Compose 时，完成第一步后跳过安装器，改用以下命令。此路径不装配 Shell 沙盒。仅在空白部署上使用，已有同名卷时先停止并核对数据。

```sh
docker build -t gugu-web:local .
docker run -d --name gugu-web --restart unless-stopped --env-file .env \
  --security-opt no-new-privileges:true -p 127.0.0.1:9595:9595 \
  -v gugu-data:/data -v gugu-config:/config gugu-web:local
```

此方式使用 `docker logs --tail=100 gugu-web` 检查启动日志。

## 3. 验证

```sh
curl -fsS http://127.0.0.1:9595/health/ready
```

返回 HTTP 200 后，打开[工作台](http://127.0.0.1:9595/)和[默认管理入口](http://127.0.0.1:9595/admin/login)。默认只监听宿主机回环地址。若修改了 `GUGU_PORT` 或后台入口，请相应调整地址。

通过安装器启动但无法就绪时，运行 `docker compose --env-file /dev/null -f compose.yaml logs --tail=100 web`，检查挂载权限与数据库版本。若只有沙盒自检失败，网页可能仍在运行，请先查[沙盒诊断](../apps/web-host/deploy/bubblewrap/README.md)，不要删除卷重新安装。
