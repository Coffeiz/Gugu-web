# Deploy Gugu Web for the first time

For a new installation, copy [.env.example](../.env.example) to `.env`, set a strong `ADMIN_PASSWORD` and protect the file. For upgrades, [check backups and database compatibility](ops/deploy.md) first.

Run from the repository root. PostgreSQL 19 and Redis start in the same container.

```sh
docker build -t gugu-web:local .
docker run -d --name gugu-web --restart unless-stopped --env-file .env \
  -p 127.0.0.1:9595:9595 -v gugu-data:/data -v gugu-config:/config gugu-web:local
```

Check [readiness](http://127.0.0.1:9595/health/ready), then open [Admin](http://127.0.0.1:9595/admin/login). The example binds to localhost. Keep both volumes together when upgrading. See [sandbox prerequisites](../apps/web-host/deploy/bubblewrap/README.md) before enabling Shell.
