# Deploy Gugu Web for the first time

[中文](quick-deploy.md) · [Deployment and recovery](ops/deploy.md) · [Web Host](../apps/web-host/README.md)

Use this procedure for a **new installation**. Before upgrading, verify the database version, volume names, backups and keys. Desktop runs locally with SQLite and does not require these services.

## 1. Prepare the environment

Run `docker compose version` from the repository root. Compose must support `up --wait`. The build requires access to the base image, system packages and the pnpm registry. The Node.js 26 application serves the main UI, Admin and API. PostgreSQL 18 and Redis 8 run in separate containers.

Create the environment file only if it does not exist.

```sh
(umask 077 && test ! -e .env && cp .env.example .env)
```

Generate unique random values for `SECRET_KEY`, `GUGU_DB_PASSWORD` and `ADMIN_PASSWORD` using a password manager. Admin login is disabled when the password is empty. The default username is `admin`. Keep `.env` private. Leave `IM__RUNTIME_OWNER=disabled` in place initially. The web app and admin console listen on all IPv4 interfaces by default. Restrict access to trusted networks. LAN clients can sign in at `http://<server-LAN-IP>:9595`. For local access only, set `GUGU_HTTP_BIND=127.0.0.1`.

The image enables offline Agent Shell and interactive terminals by default. On AppArmor hosts, [load the dedicated profile](../apps/web-host/deploy/bubblewrap/README.md) before startup. Verify sandbox readiness separately after startup.

## 2. Build, migrate and start

```sh
docker compose build web
docker compose up -d --wait postgres redis
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js apply
docker compose run --rm --no-deps web apps/web-host/dist/migrate.js check
docker compose up -d --wait web
docker compose ps
curl -fsS http://127.0.0.1:9595/health/ready
```

Only start the application after the migration check passes. To use a verified release, pin `GUGU_NODE_WEB_IMAGE` in `.env` and replace the build command with `docker compose pull web`.

## 3. Verify

1. Sign in to [Admin](http://127.0.0.1:9595/admin/login). Configure a model and test the connection.
2. Sign in to [Gugu](http://127.0.0.1:9595/) with a regular account. Create a project and upload a test file.
3. Run `docker compose restart web`, wait for readiness and confirm that settings and files persist. IM requires explicit activation.

## Troubleshooting

- If `/health` succeeds but `/health/ready` fails, check PostgreSQL connectivity and migrations. Inspect `docker compose logs --tail=100 web` locally and redact private data before sharing logs.
- Change `GUGU_HTTP_PORT` if the port is occupied. For remote access, set up HTTPS, a reverse proxy and admin host restrictions.
- Stop services with `docker compose stop`. Preserve named volumes and keys. Deleting volumes removes data, attachments, settings and logs.
