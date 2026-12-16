# 首次部署咕咕 Web

首次安装请将 [.env.example](../.env.example) 复制为 `.env`，设置高强度 `ADMIN_PASSWORD` 并限制文件访问。已有部署请先[核对备份和数据库版本](ops/deploy.md)。

在仓库根目录运行以下命令。容器内置 PostgreSQL 19 和 Redis，首次启动会初始化数据库并自动迁移。

```sh
docker build -t gugu-web:local .
docker run -d --name gugu-web --restart unless-stopped --env-file .env \
  -p 127.0.0.1:9595:9595 -v gugu-data:/data -v gugu-config:/config gugu-web:local
```

示例仅开放本机访问。等待[就绪检查](http://127.0.0.1:9595/health/ready)返回 200，再进入[管理后台](http://127.0.0.1:9595/admin/login)配置模型。若未就绪，用 `docker logs --tail=100 gugu-web` 检查挂载权限和数据库版本。升级时同时保留两个卷。使用终端前请[配置沙盒](../apps/web-host/deploy/bubblewrap/README.md)。
