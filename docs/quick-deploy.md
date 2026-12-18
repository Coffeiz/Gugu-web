# 首次部署咕咕 Web

首次安装请将 [.env.example](../.env.example) 复制为 `.env`，设置高强度 `ADMIN_PASSWORD` 并限制文件访问。已有部署请先[核对备份和数据库版本](ops/deploy.md)。

使用已发布的多架构镜像时，Docker 会为同一标签自动选择 `linux/amd64` 或 `linux/arm64`。Windows 和 macOS 需要使用 Linux 容器模式。NAS 离线导入时，x86-64 选择 `-linux-amd64.tar`，ARM64 选择 `-linux-arm64.tar`。升级前可在管理后台的「版本更新」查看当前容器平台。使用模拟运行时请按容器平台选择更新包。

从源码构建时，在仓库根目录运行以下命令。容器内置 PostgreSQL 19 和 Redis，首次启动会初始化数据库并自动迁移。

```sh
docker build -t gugu-web:local .
docker run -d --name gugu-web --restart unless-stopped --env-file .env \
  -p 127.0.0.1:9595:9595 -v gugu-data:/data -v gugu-config:/config gugu-web:local
```

示例仅开放本机访问。等待[就绪检查](http://127.0.0.1:9595/health/ready)返回 200，再进入[管理后台](http://127.0.0.1:9595/admin/login)配置模型。若未就绪，用 `docker logs --tail=100 gugu-web` 检查挂载权限和数据库版本。升级时同时保留两个卷。使用终端前请[配置沙盒](../apps/web-host/deploy/bubblewrap/README.md)。
